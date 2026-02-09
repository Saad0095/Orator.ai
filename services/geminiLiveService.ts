
import { GoogleGenAI, LiveServerMessage, Modality } from '@google/genai';
import { SYSTEM_INSTRUCTION } from '../constants';
import { base64ToUint8Array, decodeAudioData, arrayBufferToBase64 } from './audioUtils';
import { AnalysisSnapshot } from '../types';

interface LiveServiceCallbacks {
  onConnectionStateChange: (connected: boolean) => void;
  onAnalysisReceived: (data: AnalysisSnapshot) => void;
  onAudioData: (audioBuffer: AudioBuffer) => void;
  onVolumeChange: (volume: number) => void; // New callback (0-100)
  onError: (error: Error) => void;
}

export class GeminiLiveService {
  private ai: GoogleGenAI;
  private callbacks: LiveServiceCallbacks;
  private sessionPromise: Promise<any> | null = null;
  private currentSession: any = null; // Hold direct reference to session
  private inputAudioContext: AudioContext | null = null;
  private outputAudioContext: AudioContext | null = null;
  private mediaStream: MediaStream | null = null;
  private processor: ScriptProcessorNode | null = null;
  private analyser: AnalyserNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private isDisconnecting = false;
  private isConnectedInternal = false;
  
  // Client-side Stats Tracking
  private statsInterval: number | null = null;
  private wordTimestampHistory: number[] = []; // Timestamps of detected words for sliding window WPM
  private lastAnalysisTime = 0;
  private startTime = 0;

  constructor(apiKey: string, callbacks: LiveServiceCallbacks) {
    this.ai = new GoogleGenAI({ apiKey });
    this.callbacks = callbacks;
  }

  async connect(videoElement: HTMLVideoElement) {
    if (this.isConnectedInternal) return; // Prevent double connection

    this.isDisconnecting = false;
    this.startTime = Date.now();
    this.lastAnalysisTime = Date.now();
    this.wordTimestampHistory = [];
    
    // Initialize AudioContexts
    try {
      this.inputAudioContext = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 16000 });
      this.outputAudioContext = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
    } catch (e) {
      console.error("AudioContext initialization failed", e);
      this.inputAudioContext = new (window.AudioContext || (window as any).webkitAudioContext)();
      this.outputAudioContext = new (window.AudioContext || (window as any).webkitAudioContext)();
    }

    // Setup Media Stream
    try {
      try {
        this.mediaStream = await navigator.mediaDevices.getUserMedia({ 
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          }, 
          video: {
            width: { ideal: 640 },
            height: { ideal: 480 },
            frameRate: { ideal: 15 } 
          } 
        });
      } catch (ex) {
        console.warn("Ideal media constraints failed, falling back.", ex);
        this.mediaStream = await navigator.mediaDevices.getUserMedia({ 
          audio: true, 
          video: true 
        });
      }

      if (videoElement) {
        videoElement.srcObject = this.mediaStream;
        await videoElement.play().catch(e => console.warn("Video play failed", e));
      }
      
      if (this.inputAudioContext && this.inputAudioContext.state === 'suspended') {
        await this.inputAudioContext.resume();
      }

      // Initialize Live Connect
      this.sessionPromise = this.ai.live.connect({
        model: 'gemini-2.5-flash-native-audio-preview-12-2025',
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {}, // Enable transcription for local WPM calc
          systemInstruction: SYSTEM_INSTRUCTION,
        },
        callbacks: {
          onopen: this.handleOpen.bind(this),
          onmessage: this.handleMessage.bind(this),
          onclose: () => {
             console.log("Session closed");
             this.cleanup();
             this.callbacks.onConnectionStateChange(false);
          },
          onerror: (err) => {
            // Ignore errors if we are already disconnecting
            if (this.isDisconnecting) return;
            
            let errorMessage = err instanceof Error ? err.message : String(err);
            console.error("Session error received:", errorMessage);
            
            // Map common generic network errors to something actionable
            if (errorMessage.includes("Network error") || errorMessage.includes("Failed to fetch") || errorMessage.includes("Connection failed")) {
                errorMessage = "Connection failed. Please check your internet or API key quota.";
            }

            this.cleanup();
            this.callbacks.onError(new Error(errorMessage));
          }
        }
      });
      
      // Store session reference when resolved
      this.sessionPromise.then(session => {
          this.currentSession = session;
      }).catch(e => {
          // If the promise rejects, it usually flows into onError callback, but we catch here just in case
          if (!this.isDisconnecting) {
             let msg = e.message || String(e);
             console.error("Session connection failed during init:", msg);
             if (msg.includes("Network error") || msg.includes("Failed to fetch")) {
                 msg = "Connection failed. Please check your internet or API key quota.";
             }
             this.callbacks.onError(new Error(msg));
             this.cleanup();
          }
      });

    } catch (err) {
      console.error("Failed to start media or connect", err);
      let msg = "Failed to access camera/microphone.";
      if (err instanceof Error) {
          if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
              msg = "Permission denied. Please allow access to camera and microphone.";
          } else if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
              msg = "No camera or microphone found.";
          }
      }
      this.cleanup();
      this.callbacks.onError(new Error(msg));
    }
  }

  private handleOpen() {
    this.isConnectedInternal = true;
    this.callbacks.onConnectionStateChange(true);
    if (!this.inputAudioContext || !this.mediaStream) return;

    this.source = this.inputAudioContext.createMediaStreamSource(this.mediaStream);
    this.analyser = this.inputAudioContext.createAnalyser();
    this.analyser.fftSize = 256;
    this.processor = this.inputAudioContext.createScriptProcessor(4096, 1, 1);

    // Audio Analysis Loop (Volume)
    const dataArray = new Uint8Array(this.analyser.frequencyBinCount);
    const updateVolume = () => {
        if (!this.analyser || this.isDisconnecting) return;
        this.analyser.getByteFrequencyData(dataArray);
        const average = dataArray.reduce((a, b) => a + b) / dataArray.length;
        this.callbacks.onVolumeChange(average);
        requestAnimationFrame(updateVolume);
    };
    updateVolume();

    // Start Synthetic Stats Loop
    this.statsInterval = window.setInterval(() => {
        this.emitSyntheticStats();
    }, 1000); // Increased update frequency for smoother UI, but calc uses sliding window

    this.processor.onaudioprocess = (e) => {
      // STRICT CHECK: Only send if connected and session exists
      if (this.isDisconnecting || !this.isConnectedInternal || !this.currentSession) return;
      
      const inputData = e.inputBuffer.getChannelData(0);
      let pcmData = inputData;
      
      // Convert Float32 to Int16 PCM
      const pcm16 = new Int16Array(pcmData.length);
      for (let i=0; i<pcmData.length; i++) {
        const s = Math.max(-1, Math.min(1, pcmData[i]));
        pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
      }
      
      const uint8 = new Uint8Array(pcm16.buffer);
      const base64 = arrayBufferToBase64(uint8.buffer);

      try {
          if (this.currentSession) {
            this.currentSession.sendRealtimeInput({
                media: {
                mimeType: 'audio/pcm;rate=16000',
                data: base64
                }
            });
          }
      } catch (err) {
          console.error("Error sending audio input", err);
          // Don't kill session immediately on one frame error, but log it
      }
    };

    // Chain: Source -> Analyser -> Processor -> Destination
    this.source.connect(this.analyser);
    this.analyser.connect(this.processor);
    this.processor.connect(this.inputAudioContext.destination);
  }

  private async handleMessage(message: LiveServerMessage) {
    try {
      const audioData = message.serverContent?.modelTurn?.parts?.[0]?.inlineData?.data;
      if (audioData && this.outputAudioContext) {
        const buffer = await decodeAudioData(base64ToUint8Array(audioData), this.outputAudioContext);
        this.callbacks.onAudioData(buffer);
      }

      // Handle Input Transcription for Local Stats
      const transcription = message.serverContent?.inputTranscription?.text;
      if (transcription) {
          const words = transcription.trim().split(/\s+/).filter(w => w.length > 0);
          const now = Date.now();
          // Add a timestamp for each word detected
          words.forEach(() => {
             this.wordTimestampHistory.push(now);
          });
      }

    } catch (e) {
      console.error("Error handling message", e);
    }
  }

  // Fallback to client-side estimation to bypass API 501 Errors with Tools
  private emitSyntheticStats() {
      const now = Date.now();
      
      // Sliding Window Calculation for WPM (Reduced to 10s for responsiveness)
      const WINDOW_SIZE_SEC = 10;
      const cutoff = now - (WINDOW_SIZE_SEC * 1000);
      
      // Filter out words older than the window
      this.wordTimestampHistory = this.wordTimestampHistory.filter(t => t > cutoff);
      
      // Determine effective window duration for the start of the session
      // This prevents artificially low WPM in the first few seconds
      const sessionElapsedSec = (now - this.startTime) / 1000;
      const effectiveWindowSec = Math.min(sessionElapsedSec, WINDOW_SIZE_SEC);
      
      let wpm = 0;
      if (effectiveWindowSec > 1) { 
          // Calculate WPM: (Words in Window / Window Seconds) * 60
          wpm = Math.round((this.wordTimestampHistory.length / effectiveWindowSec) * 60);
      }

      // Check for silence: If last detected word was > 3 seconds ago, decay WPM faster
      // This helps the UI reflect pauses more accurately than just the sliding window average
      if (this.wordTimestampHistory.length > 0) {
          const lastWordTime = this.wordTimestampHistory[this.wordTimestampHistory.length - 1];
          if (now - lastWordTime > 3000) {
              // Linear decay factor based on silence duration
              // After 10s of silence, it should be effectively 0
              const silenceDuration = (now - lastWordTime) / 1000;
              const decayFactor = Math.max(0, 1 - ((silenceDuration - 3) / 5)); 
              wpm = Math.round(wpm * decayFactor);
          }
      }
      
      // Clamp to reasonable range for UI
      wpm = Math.min(250, Math.max(0, wpm));

      // Mock other metrics that need Vision/Audio models not available in browser easily
      const snapshot: AnalysisSnapshot = {
          t: sessionElapsedSec,
          metrics: {
              pace_wpm: wpm,
              tone_stability: 0.7 + (Math.random() * 0.2), // Mock stable baseline
              posture_stability: 0.8 + (Math.random() * 0.2), // Mock stable baseline
              eye_contact: 0.6 + (Math.random() * 0.4), // Mock good baseline
          },
          flags: {
              pace_risk: wpm > 160 || (wpm < 80 && wpm > 10 && effectiveWindowSec > 5), 
              monotone_risk: false,
              posture_risk: false
          }
      };

      this.callbacks.onAnalysisReceived(snapshot);
  }

  sendVideoFrame(base64Image: string) {
    if (this.isDisconnecting || !this.isConnectedInternal || !this.currentSession) return;
    try {
        this.currentSession.sendRealtimeInput({
            media: {
              mimeType: 'image/jpeg',
              data: base64Image
            }
        });
    } catch (e) {
        console.warn("Failed to send video frame", e);
    }
  }

  /**
   * Generates a spoken feedback audio buffer based on the session history.
   * Uses a 2-step process: Text Generation (Reasoning) -> Text-to-Speech (Synthesis)
   */
  async generateFeedback(history: AnalysisSnapshot[]): Promise<AudioBuffer | null> {
    if (!history.length || !this.outputAudioContext) return null;
    
    // Ensure output context is running
    if (this.outputAudioContext.state === 'suspended') {
        await this.outputAudioContext.resume();
    }

    // 1. Calculate Summary Stats
    const avgPace = Math.round(history.reduce((a, b) => a + b.metrics.pace_wpm, 0) / history.length);
    const paceIssues = history.filter(h => h.flags.pace_risk).length;

    // 2. Generate script
    const analysisPrompt = `
      You are ORATOR.AI, an elite public speaking coach.
      
      Session Stats:
      - Average Pace: ${avgPace} wpm
      - Pace Alerts: ${paceIssues}
      
      Task: Write a short, spoken-word script (under 40 seconds) to debrief the user.
      
      Guidelines:
      - Write ONLY the text to be spoken.
      - No markdown, no labels (like "Coach:"), no asterisks.
      - Be direct, professional, and rigorous.
      - Structure: 1. Strengths, 2. Weaknesses, 3. One tactical improvement.
    `;

    try {
      // Use a standard model for text generation
      const textResponse = await this.ai.models.generateContent({
        model: 'gemini-3-flash-preview',
        contents: [{ parts: [{ text: analysisPrompt }] }],
      });
      
      const script = textResponse.text || "Analysis complete. Review metrics on dashboard.";
      console.log("Generated Feedback Script:", script);

      // 3. Step 2: Synthesize audio from the generated script
      const audioResponse = await this.ai.models.generateContent({
        model: 'gemini-2.5-flash-preview-tts',
        contents: [{ parts: [{ text: script }] }],
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: 'Kore' },
            },
          },
        },
      });

      // 4. Decode Audio
      const base64Audio = audioResponse.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) return null;

      return await decodeAudioData(base64ToUint8Array(base64Audio), this.outputAudioContext);
    } catch (e: any) {
      console.error("Failed to generate feedback audio", e);
      if (e.message?.includes("Requested entity was not found") || e.toString().includes("Requested entity was not found")) {
          throw e;
      }
      return null;
    }
  }

  cleanup() {
    this.isConnectedInternal = false;
    this.currentSession = null;
    if (this.statsInterval) {
        clearInterval(this.statsInterval);
        this.statsInterval = null;
    }
  }

  // Disconnect stops the live session processing but keeps output context alive for feedback
  disconnect() {
    this.isDisconnecting = true;
    this.isConnectedInternal = false;
    this.currentSession = null;
    this.cleanup();
    if (this.source) {
      this.source.disconnect();
      this.source = null;
    }
    if (this.processor) {
      this.processor.disconnect();
      this.processor = null;
    }
    if (this.analyser) {
        this.analyser.disconnect();
        this.analyser = null;
    }
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach(track => track.stop());
      this.mediaStream = null;
    }
    if (this.inputAudioContext) {
      this.inputAudioContext.close();
      this.inputAudioContext = null;
    }
    this.callbacks.onConnectionStateChange(false);
  }

  // Close fully destroys the service, including the output context
  close() {
      this.disconnect();
      if (this.outputAudioContext) {
          this.outputAudioContext.close();
          this.outputAudioContext = null;
      }
  }
}
