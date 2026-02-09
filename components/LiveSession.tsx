
import React, { useEffect, useRef, useState } from 'react';
import { GeminiLiveService } from '../services/geminiLiveService';
import { Button } from './Button';
import { AnalysisSnapshot, SessionSummary } from '../types';
import { LineChart, Line, YAxis, ResponsiveContainer, XAxis, Tooltip } from 'recharts';
import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';

interface LiveSessionProps {
  apiKey: string | undefined;
  onRequestKey: () => void;
  onSessionComplete: (summary: SessionSummary) => void;
  onExit: () => void;
}

export const LiveSession: React.FC<LiveSessionProps> = ({ apiKey, onRequestKey, onSessionComplete, onExit }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const audioContextRef = useRef<AudioContext>(null);
  
  const [isConnected, setIsConnected] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [showDebrief, setShowDebrief] = useState(false);
  
  const [history, setHistory] = useState<AnalysisSnapshot[]>([]);
  const [currentSnapshot, setCurrentSnapshot] = useState<AnalysisSnapshot | null>(null);
  const [audioVolume, setAudioVolume] = useState(0); // 0-100
  const [lastUpdate, setLastUpdate] = useState<number>(Date.now());
  
  // Feedback State
  const [isGeneratingFeedback, setIsGeneratingFeedback] = useState(false);
  const [feedbackAudio, setFeedbackAudio] = useState<AudioBuffer | null>(null);
  const [isPlayingFeedback, setIsPlayingFeedback] = useState(false);
  
  const [error, setError] = useState<string | null>(null);
  
  const serviceRef = useRef<GeminiLiveService | null>(null);
  const frameIntervalRef = useRef<number | null>(null);
  const nextStartTimeRef = useRef<number>(0);

  // Vision / MediaPipe State
  const [faceLandmarker, setFaceLandmarker] = useState<FaceLandmarker | null>(null);
  const eyeContactRef = useRef<number>(0);

  // Initialize MediaPipe Vision
  useEffect(() => {
    let landmarker: FaceLandmarker | null = null;

    const loadVision = async () => {
        try {
            const vision = await FilesetResolver.forVisionTasks(
                "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm"
            );
            landmarker = await FaceLandmarker.createFromOptions(vision, {
                baseOptions: {
                    modelAssetPath: `https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task`,
                    delegate: "GPU"
                },
                runningMode: "VIDEO",
                numFaces: 1
            });
            setFaceLandmarker(landmarker);
        } catch (e) {
            console.error("Failed to load MediaPipe Vision", e);
        }
    };
    loadVision();
    
    // Cleanup MediaPipe resources on unmount
    return () => {
        if (landmarker) {
            landmarker.close();
        }
    };
  }, []);

  // Initialize service
  useEffect(() => {
    if (!apiKey) return;
    
    // Cleanup previous service instance if exists to prevent race conditions
    if (serviceRef.current) {
        serviceRef.current.close();
    }
    
    serviceRef.current = new GeminiLiveService(apiKey, {
      onConnectionStateChange: (connected) => {
        setIsConnected(connected);
        setIsConnecting(false);
        if (connected) {
          startVideoProcessing();
          setShowDebrief(false);
          setFeedbackAudio(null);
        } else {
          stopVideoProcessing();
        }
      },
      onAnalysisReceived: (data) => {
        // OVERRIDE: Client-side vision correction
        // If the vision model is running, use its data to correct the synthetic stream
        if (eyeContactRef.current !== undefined) {
             data.metrics.eye_contact = eyeContactRef.current;
             
             // If no face detected (0), zero out posture and tone
             if (eyeContactRef.current === 0) {
                 data.metrics.posture_stability = 0;
                 data.flags.posture_risk = true;
                 data.metrics.tone_stability = 0;
             }
        }

        setHistory(prev => [...prev.slice(-59), data]); // Keep last 60ish data points for graph
        setCurrentSnapshot(data);
        setLastUpdate(Date.now());
      },
      onAudioData: (buffer) => {
        queueAudio(buffer);
      },
      onVolumeChange: (vol) => {
        setAudioVolume(vol);
      },
      onError: (err) => {
        setError(err.message);
        setIsConnecting(false);
        setIsConnected(false);
      }
    });

    return () => {
      serviceRef.current?.close();
      serviceRef.current = null;
      stopVideoProcessing();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiKey]);

  // Face Detection Loop
  useEffect(() => {
    let animId: number;
    const detectFace = () => {
        if (isConnected && faceLandmarker && videoRef.current && videoRef.current.readyState >= 2) {
             const startTimeMs = performance.now();
             const results = faceLandmarker.detectForVideo(videoRef.current, startTimeMs);
             
             if (results.faceLandmarks.length > 0) {
                 // 1. Face Detected
                 const landmarks = results.faceLandmarks[0];
                 const nose = landmarks[1]; // Nose tip
                 
                 // 2. Simple Gaze Heuristic: Is nose horizontally centered?
                 // Video Coords: 0 (left) -> 1 (right). Center is 0.5
                 const distFromCenter = Math.abs(nose.x - 0.5);
                 
                 // Score: 1.0 (perfect center) -> 0.0 (edge)
                 // Tolerance: 0.1 from center is "perfect" (1.0). > 0.3 starts dropping.
                 let score = 0.95; // Baseline high when face present
                 
                 if (distFromCenter > 0.15) {
                     // Penalize looking away
                     score = Math.max(0.2, 1 - (distFromCenter - 0.15) * 4);
                 }
                 
                 eyeContactRef.current = score;
             } else {
                 // No Face Detected
                 eyeContactRef.current = 0;
             }
        }
        animId = requestAnimationFrame(detectFace);
    };

    if (isConnected) {
        detectFace();
    }
    return () => cancelAnimationFrame(animId);
  }, [isConnected, faceLandmarker]);

  const queueAudio = (buffer: AudioBuffer) => {
    if (!audioContextRef.current) {
      audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
    }
    
    const ctx = audioContextRef.current;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);

    const currentTime = ctx.currentTime;
    if (nextStartTimeRef.current < currentTime) {
      nextStartTimeRef.current = currentTime;
    }
    
    source.start(nextStartTimeRef.current);
    nextStartTimeRef.current += buffer.duration;
  };

  const playFeedback = () => {
    if (!feedbackAudio) return;
    
    if (!audioContextRef.current) {
       audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
    }
    const ctx = audioContextRef.current;
    if (ctx.state === 'suspended') ctx.resume();

    const source = ctx.createBufferSource();
    source.buffer = feedbackAudio;
    source.connect(ctx.destination);
    
    setIsPlayingFeedback(true);
    source.onended = () => setIsPlayingFeedback(false);
    source.start();
  };

  const startSession = async () => {
    if (!apiKey) {
      onRequestKey();
      return;
    }
    if (!serviceRef.current) return;
    
    setError(null);
    setIsConnecting(true);
    setHistory([]);
    setCurrentSnapshot(null);
    setShowDebrief(false);
    setFeedbackAudio(null);
    
    try {
      if (videoRef.current) {
        await serviceRef.current.connect(videoRef.current);
      }
    } catch (e) {
      // Error is handled in callback
      console.error("Start session caught error", e);
    }
  };

  const stopSession = async () => {
    serviceRef.current?.disconnect();
    setIsConnected(false);
    stopVideoProcessing();
    
    // 1. Calculate final stats
    const finalStats = calculateSessionStats();
    setShowDebrief(true);
    
    // 2. Generate summary for dashboard
    if (finalStats) {
        const takeaways = [];
        if (finalStats.issues === 0) takeaways.push("Excellent technical execution.");
        if (history.filter(h => h.flags.pace_risk).length > 2) takeaways.push("Pace variance detected.");
        if (history.filter(h => h.flags.monotone_risk).length > 2) takeaways.push("Monotone delivery in segments.");
        if (finalStats.avgEye < 50) takeaways.push("Eye contact needs improvement.");
        if (takeaways.length === 0) takeaways.push("Steady performance.");

        const summary: SessionSummary = {
            id: Date.now().toString(),
            date: new Date().toLocaleDateString(),
            duration: finalStats.duration,
            metrics: {
                avgPace: finalStats.avgPace,
                avgEyeContact: finalStats.avgEye,
                avgTone: finalStats.avgTone
            },
            keyTakeaways: takeaways
        };
        onSessionComplete(summary);
    }

    // 3. Generate Feedback audio
    if (serviceRef.current && history.length > 0) {
        setIsGeneratingFeedback(true);
        try {
            const audio = await serviceRef.current.generateFeedback(history);
            setFeedbackAudio(audio);
        } catch (e: any) {
             const errMsg = e.message || String(e);
             if (errMsg.includes("Requested entity was not found") || errMsg.includes("404")) {
                 console.warn("Model or Key error detected, prompting for key selection.");
                 onRequestKey();
             } else {
                 console.error("Feedback generation failed", e);
             }
        } finally {
            setIsGeneratingFeedback(false);
        }
    }
  };

  const startVideoProcessing = () => {
    if (frameIntervalRef.current) return;
    // Throttled to 1000ms (1 FPS) to avoid saturating upload on weaker connections
    frameIntervalRef.current = window.setInterval(() => {
       captureAndSendFrame();
    }, 1000);
  };

  const stopVideoProcessing = () => {
    if (frameIntervalRef.current) {
      clearInterval(frameIntervalRef.current);
      frameIntervalRef.current = null;
    }
  };

  const captureAndSendFrame = async () => {
    if (!videoRef.current || !canvasRef.current || !serviceRef.current) return;
    const vid = videoRef.current;
    const canvas = canvasRef.current;
    if (vid.videoWidth === 0 || vid.videoHeight === 0) return;

    // Reduced resolution for bandwidth optimization
    canvas.width = vid.videoWidth / 2; 
    canvas.height = vid.videoHeight / 2;
    
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
      const base64 = canvas.toDataURL('image/jpeg', 0.6).split(',')[1];
      serviceRef.current.sendVideoFrame(base64);
    }
  };

  const calculateSessionStats = () => {
      if (history.length === 0) return null;
      
      const avgPace = history.reduce((acc, curr) => acc + curr.metrics.pace_wpm, 0) / history.length;
      const avgTone = history.reduce((acc, curr) => acc + curr.metrics.tone_stability, 0) / history.length;
      const avgEye = history.reduce((acc, curr) => acc + curr.metrics.eye_contact, 0) / history.length;
      
      const paceRisks = history.filter(h => h.flags.pace_risk).length;
      const monotoneRisks = history.filter(h => h.flags.monotone_risk).length;
      
      return {
          avgPace: Math.round(avgPace),
          avgTone: Math.round(avgTone * 100),
          avgEye: Math.round(avgEye * 100),
          issues: paceRisks + monotoneRisks,
          duration: history.length * 2 // approx, based on sample rate 2s
      };
  };

  const stats = calculateSessionStats();

  return (
    <div className="lg:h-[calc(100vh-64px)] p-4 md:p-6 grid grid-cols-1 lg:grid-cols-3 gap-6 animate-in fade-in">
      
      {/* Video Area */}
      <div className="lg:col-span-2 relative bg-black rounded-3xl overflow-hidden border border-zinc-800 shadow-2xl flex flex-col aspect-video lg:aspect-auto group">
        <video 
          ref={videoRef} 
          className={`w-full h-full object-cover transform scale-x-[-1] transition-opacity duration-500 ${showDebrief ? 'opacity-20' : 'opacity-100'}`}
          muted 
          playsInline
        />
        <canvas ref={canvasRef} className="hidden" />

        {/* HUD Elements (Decoration) */}
        {isConnected && (
            <div className="absolute inset-0 pointer-events-none">
                {/* Corner Brackets */}
                <div className="absolute top-4 left-4 w-8 h-8 border-l-2 border-t-2 border-indigo-500/50 rounded-tl-lg"></div>
                <div className="absolute top-4 right-4 w-8 h-8 border-r-2 border-t-2 border-indigo-500/50 rounded-tr-lg"></div>
                <div className="absolute bottom-4 left-4 w-8 h-8 border-l-2 border-b-2 border-indigo-500/50 rounded-bl-lg"></div>
                <div className="absolute bottom-4 right-4 w-8 h-8 border-r-2 border-b-2 border-indigo-500/50 rounded-br-lg"></div>
                
                {/* Center Reticle */}
                <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-32 h-32 border border-white/10 rounded-full flex items-center justify-center">
                    <div className="w-1 h-1 bg-white/50 rounded-full"></div>
                </div>

                {/* Scan Line */}
                <div className="absolute inset-x-0 h-0.5 bg-indigo-500/30 animate-[scan_3s_ease-in-out_infinite] shadow-[0_0_10px_rgba(99,102,241,0.5)]"></div>
            </div>
        )}
        
        {/* Connection Status Overlay */}
        <div className="absolute top-4 left-4 md:top-6 md:left-6 flex gap-3 z-10">
          <div className={`px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider flex items-center gap-2 ${isConnected ? 'bg-red-500/20 text-red-500 border border-red-500/30' : 'bg-zinc-800/80 text-zinc-400'}`}>
            <span className={`w-2 h-2 rounded-full ${isConnected ? 'bg-red-500 animate-pulse' : 'bg-zinc-500'}`}></span>
            {isConnected ? 'Live Analysis' : 'Standby'}
          </div>
        </div>

        {/* Live Flags Overlay */}
        {currentSnapshot && !showDebrief && (
           <div className="absolute top-4 right-4 md:top-6 md:right-6 flex flex-col gap-2 items-end z-10">
             {currentSnapshot.flags.pace_risk && (
                <div className="bg-red-500/90 text-white px-3 py-1.5 md:px-4 md:py-2 rounded-lg font-bold text-xs md:text-sm shadow-lg animate-pulse border border-red-400 transition-all">
                   PACE ALERT
                </div>
             )}
             {currentSnapshot.flags.monotone_risk && (
                <div className="bg-amber-500/90 text-black px-3 py-1.5 md:px-4 md:py-2 rounded-lg font-bold text-xs md:text-sm shadow-lg animate-pulse border border-amber-400 transition-all">
                   MONOTONE
                </div>
             )}
             {currentSnapshot.flags.posture_risk && (
                <div className="bg-blue-500/90 text-white px-3 py-1.5 md:px-4 md:py-2 rounded-lg font-bold text-xs md:text-sm shadow-lg animate-pulse border border-blue-400 transition-all">
                   POSTURE CHECK
                </div>
             )}
           </div>
        )}

        {/* Start / Standby Overlay */}
        {!isConnected && !isConnecting && !showDebrief && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/60 backdrop-blur-sm z-10">
             <div className="text-center space-y-6 max-w-md px-6">
                <div className="w-16 h-16 md:w-20 md:h-20 bg-zinc-800/50 rounded-full mx-auto flex items-center justify-center border border-zinc-700 shadow-[0_0_30px_rgba(255,255,255,0.05)]">
                    <svg className="w-8 h-8 md:w-10 md:h-10 text-zinc-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
                    </svg>
                </div>
                <div>
                  <h2 className="text-xl md:text-2xl font-bold text-white mb-2 tracking-tight">System Ready</h2>
                  <p className="text-sm md:text-base text-zinc-400">Initialize autonomous observation sequence.</p>
                </div>
                <Button onClick={startSession} className="w-full py-3 md:py-4 text-base md:text-lg hover:shadow-[0_0_20px_rgba(79,70,229,0.4)] transition-shadow">
                   Engage Sensors
                </Button>
                {error && <p className="text-red-400 text-sm bg-red-500/10 p-2 rounded border border-red-500/20">{error}</p>}
             </div>
          </div>
        )}

        {/* Loading Overlay */}
        {isConnecting && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/80 backdrop-blur-sm z-10">
              <div className="flex flex-col items-center gap-4">
                  <div className="relative">
                      <div className="w-12 h-12 border-4 border-indigo-500/30 rounded-full"></div>
                      <div className="absolute inset-0 w-12 h-12 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin"></div>
                  </div>
                  <p className="text-indigo-400 font-mono text-sm animate-pulse">ESTABLISHING LINK...</p>
              </div>
          </div>
        )}

        {/* Mission Debrief Overlay */}
        {showDebrief && (
            <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/80 backdrop-blur-md animate-in fade-in zoom-in-95 duration-300">
                <div className="bg-zinc-900 border border-zinc-700 rounded-2xl p-8 max-w-lg w-full shadow-2xl">
                    <div className="flex justify-between items-start mb-6">
                        <div>
                            <h2 className="text-2xl font-bold text-white">Mission Debrief</h2>
                            <p className="text-zinc-400 text-sm">Session Complete</p>
                        </div>
                    </div>
                    
                    {stats ? (
                      <div className="grid grid-cols-2 gap-4 mb-8">
                          <div className="bg-zinc-950 p-4 rounded-xl border border-zinc-800">
                              <div className="text-zinc-500 text-xs uppercase mb-1">Avg Pace</div>
                              <div className="text-2xl font-bold text-white">{stats.avgPace} <span className="text-sm font-normal text-zinc-600">wpm</span></div>
                          </div>
                          <div className="bg-zinc-950 p-4 rounded-xl border border-zinc-800">
                              <div className="text-zinc-500 text-xs uppercase mb-1">Avg Eye Contact</div>
                              <div className={`text-2xl font-bold ${stats.avgEye > 50 ? 'text-emerald-400' : 'text-amber-400'}`}>
                                  {stats.avgEye}%
                              </div>
                          </div>
                          <div className="bg-zinc-950 p-4 rounded-xl border border-zinc-800">
                              <div className="text-zinc-500 text-xs uppercase mb-1">Tone Stability</div>
                              <div className="text-2xl font-bold text-indigo-400">{stats.avgTone}%</div>
                          </div>
                          <div className="bg-zinc-950 p-4 rounded-xl border border-zinc-800">
                              <div className="text-zinc-500 text-xs uppercase mb-1">Detections</div>
                              <div className="text-2xl font-bold text-red-400">{stats.issues}</div>
                          </div>
                      </div>
                    ) : (
                      <div className="p-4 bg-zinc-800/50 rounded-lg text-center mb-8 text-zinc-400">
                        Insufficient data for analysis.
                      </div>
                    )}

                    {/* AI Coach Feedback Section */}
                    <div className="mb-8 bg-indigo-900/20 border border-indigo-500/30 rounded-xl p-4">
                        <div className="flex items-center justify-between mb-2">
                             <div className="text-indigo-400 font-bold text-sm uppercase tracking-wider flex items-center gap-2">
                                <span className="w-2 h-2 bg-indigo-500 rounded-full animate-pulse"></span>
                                AI Coach Feedback
                             </div>
                        </div>
                        
                        {isGeneratingFeedback ? (
                            <div className="flex items-center gap-3 text-zinc-400 text-sm py-2">
                                <div className="w-4 h-4 border-2 border-zinc-500 border-t-transparent rounded-full animate-spin"></div>
                                Generating speech critique...
                            </div>
                        ) : feedbackAudio ? (
                            <div className="flex items-center gap-3">
                                <Button 
                                    onClick={playFeedback} 
                                    disabled={isPlayingFeedback}
                                    className={`flex-1 ${isPlayingFeedback ? 'bg-indigo-500 text-white' : 'bg-indigo-600 hover:bg-indigo-500'}`}
                                >
                                    {isPlayingFeedback ? (
                                        <>
                                            <span className="animate-pulse">Playing...</span>
                                            <span className="flex gap-1 items-end h-3 ml-2">
                                                <span className="w-1 bg-white h-2 animate-bounce"></span>
                                                <span className="w-1 bg-white h-3 animate-bounce delay-100"></span>
                                                <span className="w-1 bg-white h-1 animate-bounce delay-200"></span>
                                            </span>
                                        </>
                                    ) : (
                                        <>
                                            <svg className="w-5 h-5 mr-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z" />
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                                            </svg>
                                            Play Audio Critique
                                        </>
                                    )}
                                </Button>
                            </div>
                        ) : (
                            <div className="text-sm text-zinc-500 italic">No audio feedback available for this session. (Session too short or error)</div>
                        )}
                    </div>
                    
                    <div className="flex gap-3">
                        <Button variant="primary" onClick={startSession} className="flex-1">
                            New Session
                        </Button>
                        <Button variant="secondary" onClick={onExit} className="flex-1">
                            Close Report
                        </Button>
                    </div>
                </div>
            </div>
        )}
      </div>

      {/* Sidebar / HUD */}
      <div className="flex flex-col gap-6 lg:h-full lg:overflow-hidden">
        
        {/* Real-time Metrics */}
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 md:p-6 lg:flex-1 flex flex-col min-h-0 relative overflow-hidden">
          {/* Audio Visualizer Background Effect */}
          <div className="absolute top-0 right-0 p-6 opacity-20 pointer-events-none">
              <div className="flex items-end gap-1 h-8">
                  {[...Array(5)].map((_, i) => (
                      <div 
                        key={i} 
                        className="w-1.5 bg-indigo-500 rounded-t transition-all duration-75"
                        style={{ height: `${Math.max(10, Math.min(100, audioVolume * (1 + i*0.2) * 2))}%` }}
                      ></div>
                  ))}
              </div>
          </div>

          <h3 className="text-sm font-semibold text-zinc-500 uppercase tracking-wider mb-4 flex justify-between items-center z-10">
             <span>Observation Stream</span>
             {isConnected && (
                 <div className="flex items-center gap-3">
                     {/* RX Data Indicator */}
                     <div 
                        className={`flex items-center gap-1.5 px-2 py-0.5 rounded bg-zinc-800/50 border border-zinc-700 transition-colors duration-200 ${Date.now() - lastUpdate < 500 ? 'border-emerald-500/50 bg-emerald-500/10' : ''}`}
                     >
                        <div className={`w-1.5 h-1.5 rounded-full ${Date.now() - lastUpdate < 500 ? 'bg-emerald-400' : 'bg-zinc-600'}`}></div>
                        <span className="text-[10px] font-mono text-zinc-400">RX</span>
                     </div>
                     <div className="h-4 w-[1px] bg-zinc-800"></div>
                     <div className="flex gap-0.5 items-end h-3">
                        {[...Array(3)].map((_, i) => (
                            <div key={i} className="w-1 bg-red-500 animate-pulse" style={{ height: '100%', animationDelay: `${i*0.1}s`}}></div>
                        ))}
                     </div>
                     <span className="text-xs text-red-500 font-mono font-bold">LIVE</span>
                 </div>
             )}
          </h3>
          
          <div className="space-y-4 lg:flex-1 lg:overflow-y-auto pr-0 lg:pr-2 custom-scrollbar z-10">
             {/* Pace Card */}
             <div className="bg-black/40 rounded-xl p-4 border border-zinc-800 backdrop-blur-sm">
                <div className="flex justify-between items-end mb-2">
                    <span className="text-zinc-400 text-xs">PACE</span>
                    <span className="text-xl font-bold text-white font-mono">
                        {currentSnapshot?.metrics.pace_wpm ?? '--'} <span className="text-xs font-normal text-zinc-600 font-sans">wpm</span>
                    </span>
                </div>
                <div className="h-12 w-full">
                   <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={history}>
                         <Line type="monotone" dataKey="metrics.pace_wpm" stroke="#818cf8" strokeWidth={2} dot={false} isAnimationActive={false} />
                         <YAxis hide domain={[0, 200]} />
                      </LineChart>
                   </ResponsiveContainer>
                </div>
             </div>

             {/* Tone Stability */}
             <div className="bg-black/40 rounded-xl p-4 border border-zinc-800 backdrop-blur-sm">
                <div className="flex justify-between items-end mb-2">
                    <span className="text-zinc-400 text-xs">TONE STABILITY</span>
                    <span className="text-xl font-bold text-white font-mono">
                        {currentSnapshot ? (currentSnapshot.metrics.tone_stability * 100).toFixed(0) : '--'}%
                    </span>
                </div>
                 <div className="w-full bg-zinc-800 h-1.5 rounded-full overflow-hidden">
                    <div 
                        className="h-full bg-amber-500 transition-all duration-500 ease-out"
                        style={{ width: `${(currentSnapshot?.metrics.tone_stability ?? 0) * 100}%` }}
                    />
                 </div>
             </div>

             {/* Eye Contact */}
             <div className="bg-black/40 rounded-xl p-4 border border-zinc-800 backdrop-blur-sm">
                <div className="flex justify-between items-end mb-2">
                    <span className="text-zinc-400 text-xs">EYE CONTACT</span>
                    <span className="text-xl font-bold text-white font-mono">
                        {currentSnapshot ? (currentSnapshot.metrics.eye_contact * 100).toFixed(0) : '--'}%
                    </span>
                </div>
                 <div className="w-full bg-zinc-800 h-1.5 rounded-full overflow-hidden">
                    <div 
                        className="h-full bg-emerald-500 transition-all duration-500 ease-out"
                        style={{ width: `${(currentSnapshot?.metrics.eye_contact ?? 0) * 100}%` }}
                    />
                 </div>
             </div>

              {/* Posture Stability */}
             <div className="bg-black/40 rounded-xl p-4 border border-zinc-800 backdrop-blur-sm">
                <div className="flex justify-between items-end mb-2">
                    <span className="text-zinc-400 text-xs">POSTURE STABILITY</span>
                    <span className="text-xl font-bold text-white font-mono">
                        {currentSnapshot ? (currentSnapshot.metrics.posture_stability * 100).toFixed(0) : '--'}%
                    </span>
                </div>
                <div className="h-12 w-full">
                   <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={history}>
                         <Line type="step" dataKey="metrics.posture_stability" stroke="#3b82f6" strokeWidth={2} dot={false} isAnimationActive={false} />
                         <YAxis hide domain={[0, 1]} />
                      </LineChart>
                   </ResponsiveContainer>
                </div>
             </div>
          </div>
        </div>

        {/* Controls */}
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 md:p-6 shrink-0">
             {isConnected ? (
                 <Button 
                   variant="danger" 
                   className="w-full py-3 font-bold tracking-wide"
                   onClick={stopSession}
                 >
                    TERMINATE SESSION
                 </Button>
             ) : (
                <div className="text-center text-sm text-zinc-500">
                    Awaiting initialization.
                </div>
             )}
        </div>
      </div>
      
      <style>{`
        @keyframes scan {
            0% { top: 0%; opacity: 0; }
            10% { opacity: 1; }
            90% { opacity: 1; }
            100% { top: 100%; opacity: 0; }
        }
      `}</style>
    </div>
  );
};
