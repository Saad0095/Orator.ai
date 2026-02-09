
import React, { useState, useEffect } from 'react';
import { Header } from './components/Header';
import { Dashboard } from './components/Dashboard';
import { LiveSession } from './components/LiveSession';
import { AppView, SessionSummary } from './types';
import { MOCK_HISTORY } from './constants';

const App: React.FC = () => {
  const [view, setView] = useState<AppView>(AppView.DASHBOARD);
  const [apiKey, setApiKey] = useState<string | undefined>(process.env.API_KEY);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  
  // Load from local storage or use mock, persist on change
  const [sessionHistory, setSessionHistory] = useState<SessionSummary[]>(() => {
    if (typeof window !== 'undefined') {
        const saved = localStorage.getItem('orator_session_history');
        if (saved !== null) { // Check specifically for null (key missing) vs empty string
            try {
                return JSON.parse(saved);
            } catch (e) {
                console.error("Failed to parse history", e);
            }
        }
    }
    return MOCK_HISTORY;
  });

  useEffect(() => {
    localStorage.setItem('orator_session_history', JSON.stringify(sessionHistory));
  }, [sessionHistory]);

  // Check for API Key on mount if not in env
  useEffect(() => {
    const checkKey = async () => {
        if (!apiKey && (window as any).aistudio) {
            const hasKey = await (window as any).aistudio.hasSelectedApiKey();
            if (hasKey) {
                 setApiKey(process.env.API_KEY);
            }
        }
    };
    checkKey();
  }, [apiKey]);

  const handleRequestKey = async () => {
      if ((window as any).aistudio) {
          await (window as any).aistudio.openSelectKey();
          setApiKey(process.env.API_KEY); 
      } else {
          console.warn("AI Studio helper not found.");
      }
  };

  const handleSessionComplete = (summary: SessionSummary) => {
    setSessionHistory(prev => [...prev, summary]);
    // Do not redirect here; allow user to view debrief.
  };

  const handleExitLiveSession = () => {
      setView(AppView.DASHBOARD);
  };

  const executeClearHistory = () => {
      const emptyHistory: SessionSummary[] = [];
      setSessionHistory(emptyHistory);
      // Force immediate update to storage to ensure persistence even if useEffect is delayed
      localStorage.setItem('orator_session_history', JSON.stringify(emptyHistory));
      setShowClearConfirm(false);
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 font-sans selection:bg-indigo-500/30">
      <Header currentView={view} onChangeView={setView} />
      
      <main className="max-w-7xl mx-auto">
        {view === AppView.DASHBOARD && <Dashboard history={sessionHistory} />}
        {view === AppView.LIVE_SESSION && (
            <LiveSession 
                apiKey={apiKey} 
                onRequestKey={handleRequestKey}
                onSessionComplete={handleSessionComplete}
                onExit={handleExitLiveSession}
            />
        )}
        {view === AppView.HISTORY && (
            <div className="p-6 md:p-12 text-center text-zinc-500 animate-in fade-in slide-in-from-bottom-4">
                <div className="max-w-3xl mx-auto">
                    <div className="flex justify-between items-center mb-8">
                        <h2 className="text-2xl font-bold text-white">Historical Archives</h2>
                        {sessionHistory.length > 0 && (
                            <div className="flex items-center gap-2">
                                {!showClearConfirm ? (
                                    <button 
                                        onClick={() => setShowClearConfirm(true)}
                                        className="text-xs text-red-400 hover:text-red-300 border border-red-900/50 bg-red-900/10 px-3 py-1.5 rounded transition-colors"
                                    >
                                        Clear Archives
                                    </button>
                                ) : (
                                    <div className="flex items-center gap-2 animate-in fade-in slide-in-from-right-2 duration-200">
                                        <span className="text-xs text-zinc-400">Are you sure?</span>
                                        <button 
                                            onClick={executeClearHistory}
                                            className="text-xs text-white bg-red-600 hover:bg-red-500 px-3 py-1.5 rounded transition-colors font-medium shadow-lg shadow-red-900/20"
                                        >
                                            Yes, Delete
                                        </button>
                                        <button 
                                            onClick={() => setShowClearConfirm(false)}
                                            className="text-xs text-zinc-400 hover:text-zinc-200 px-3 py-1.5 rounded transition-colors border border-zinc-800 hover:bg-zinc-800"
                                        >
                                            Cancel
                                        </button>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>

                    {sessionHistory.length === 0 ? (
                        <div className="py-12 border border-zinc-800 border-dashed rounded-2xl bg-zinc-900/30">
                            <p>No sessions recorded yet.</p>
                            <button className="mt-4 text-indigo-400 hover:text-indigo-300 underline" onClick={() => setView(AppView.LIVE_SESSION)}>Start your first session</button>
                        </div>
                    ) : (
                        <div className="space-y-4">
                            {[...sessionHistory].reverse().map((sess) => (
                                <div key={sess.id} className="bg-zinc-900 border border-zinc-800 p-4 rounded-xl flex flex-col md:flex-row justify-between items-start md:items-center gap-4 hover:border-zinc-700 transition-colors">
                                    <div className="text-left">
                                        <div className="text-white font-mono font-bold text-lg">{sess.date}</div>
                                        <div className="text-xs text-zinc-500">Duration: {sess.duration}s</div>
                                    </div>
                                    
                                    <div className="flex gap-2 md:gap-6 w-full md:w-auto overflow-x-auto">
                                        <div className="bg-black/40 px-3 py-2 rounded-lg border border-zinc-800 min-w-[80px]">
                                            <div className="text-[10px] text-zinc-500 uppercase tracking-wider">Pace</div>
                                            <div className="text-white font-bold">{sess.metrics.avgPace} <span className="text-xs font-normal text-zinc-600">wpm</span></div>
                                        </div>
                                        <div className="bg-black/40 px-3 py-2 rounded-lg border border-zinc-800 min-w-[80px]">
                                            <div className="text-[10px] text-zinc-500 uppercase tracking-wider">Eye</div>
                                            <div className={`${sess.metrics.avgEyeContact > 50 ? 'text-emerald-400' : 'text-amber-400'} font-bold`}>
                                                {sess.metrics.avgEyeContact}%
                                            </div>
                                        </div>
                                        <div className="bg-black/40 px-3 py-2 rounded-lg border border-zinc-800 min-w-[80px]">
                                            <div className="text-[10px] text-zinc-500 uppercase tracking-wider">Tone</div>
                                            <div className="text-indigo-400 font-bold">{sess.metrics.avgTone}%</div>
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                    
                    <button className="mt-12 text-zinc-400 hover:text-white transition-colors" onClick={() => setView(AppView.DASHBOARD)}>
                        &larr; Return to Dashboard
                    </button>
                </div>
            </div>
        )}
      </main>
    </div>
  );
};

export default App;
