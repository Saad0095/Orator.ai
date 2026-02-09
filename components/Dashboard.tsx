
import React from 'react';
import { SessionSummary, AppView } from '../types';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, RadarChart, PolarGrid, PolarAngleAxis, PolarRadiusAxis, Radar } from 'recharts';

interface DashboardProps {
  history: SessionSummary[];
}

export const Dashboard: React.FC<DashboardProps> = ({ history }) => {
  if (!history || history.length === 0) {
    return (
        <div className="p-12 flex flex-col items-center justify-center min-h-[50vh] animate-in fade-in">
             <div className="w-16 h-16 bg-zinc-900 rounded-full flex items-center justify-center mb-6 border border-zinc-800">
                <svg className="w-8 h-8 text-zinc-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                </svg>
             </div>
             <h2 className="text-2xl font-bold text-white mb-2">Awaiting Data</h2>
             <p className="text-zinc-500 max-w-md text-center">
                 Your autonomous coach is ready. Complete your first live session to generate a performance baseline.
             </p>
        </div>
    );
  }

  // Aggregate data for charts
  const historyData = history.map((sess, idx) => ({
    name: `Sess ${idx + 1}`,
    pace: sess.metrics.avgPace,
    eyeContact: sess.metrics.avgEyeContact,
    tone: sess.metrics.avgTone,
  }));

  const latest = history[history.length - 1];
  
  // Calculate improvement vs average of previous (if exists)
  const prev = history.length > 1 ? history[history.length - 2] : null;
  const paceDiff = prev ? latest.metrics.avgPace - prev.metrics.avgPace : 0;
  
  // Dynamic Score Calculation
  // 1. Pace: Target ~150wpm. 
  const paceScore = Math.min(100, Math.round((latest.metrics.avgPace / 150) * 100));
  const eyeScore = Math.round(latest.metrics.avgEyeContact);
  const toneScore = Math.round(latest.metrics.avgTone);
  // Mock metrics for full radar (placeholder for future AI analysis)
  const volumeScore = 75; 
  const sentimentScore = 85; 

  const radarData = [
    { subject: 'Pace', A: paceScore, fullMark: 100 },
    { subject: 'Eye Contact', A: eyeScore, fullMark: 100 },
    { subject: 'Tone', A: toneScore, fullMark: 100 },
    { subject: 'Volume', A: volumeScore, fullMark: 100 }, 
    { subject: 'Sentiment', A: sentimentScore, fullMark: 100 }, 
  ];

  const overallScore = Math.round(
    (paceScore + eyeScore + toneScore + volumeScore + sentimentScore) / 5
  );

  return (
    <div className="p-4 md:p-6 space-y-6 md:space-y-8 animate-in fade-in duration-500">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-white">Welcome back, Speaker.</h1>
          <p className="text-zinc-400 mt-1 text-sm md:text-base">
              Latest Session: {latest.date} • {latest.duration} seconds
          </p>
        </div>
        <div className="bg-zinc-900 border border-zinc-800 px-4 py-2 rounded-lg w-full md:w-auto">
          <span className="text-sm text-zinc-500 uppercase tracking-wider font-semibold block">Action Era</span>
          <div className="text-indigo-400 font-bold">Focus: Eye Contact Consistency</div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main Stats Area */}
        <div className="lg:col-span-2 space-y-6">
          <div className="bg-zinc-900/50 border border-zinc-800 rounded-2xl p-4 md:p-6">
            <div className="flex justify-between items-center mb-6">
                <h3 className="text-lg font-semibold text-white">Progress Over Time</h3>
                <div className="text-xs text-zinc-500 bg-zinc-800 px-2 py-1 rounded">Last {history.length} Sessions</div>
            </div>
            <div className="h-[250px] md:h-[300px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={historyData}>
                  <defs>
                    <linearGradient id="colorPace" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#818cf8" stopOpacity={0.3}/>
                      <stop offset="95%" stopColor="#818cf8" stopOpacity={0}/>
                    </linearGradient>
                    <linearGradient id="colorEye" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#34d399" stopOpacity={0.3}/>
                      <stop offset="95%" stopColor="#34d399" stopOpacity={0}/>
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
                  <XAxis dataKey="name" stroke="#71717a" tick={{fill: '#71717a', fontSize: 12}} axisLine={false} tickLine={false} tickMargin={10} />
                  <YAxis stroke="#71717a" tick={{fill: '#71717a', fontSize: 12}} axisLine={false} tickLine={false} />
                  <Tooltip 
                    contentStyle={{ backgroundColor: '#18181b', borderColor: '#27272a', borderRadius: '8px' }}
                    itemStyle={{ color: '#e4e4e7' }}
                  />
                  <Area type="monotone" dataKey="pace" stroke="#818cf8" strokeWidth={2} fillOpacity={1} fill="url(#colorPace)" name="Pace (wpm)" />
                  <Area type="monotone" dataKey="eyeContact" stroke="#34d399" strokeWidth={2} fillOpacity={1} fill="url(#colorEye)" name="Eye Contact %" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
          
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
             <div className="bg-zinc-900/50 border border-zinc-800 rounded-2xl p-4 md:p-6">
                <h3 className="text-lg font-semibold text-white mb-2">Autonomous Plan</h3>
                <div className="space-y-4">
                  <div className="flex gap-4 items-start">
                    <div className="w-8 h-8 rounded-full bg-indigo-500/10 text-indigo-400 flex items-center justify-center font-bold text-sm shrink-0">1</div>
                    <div>
                      <h4 className="font-medium text-zinc-200">Pause Calibration</h4>
                      <p className="text-sm text-zinc-500">Your causal analysis shows rushed delivery correlates with shallow breathing. Practice 2s pauses.</p>
                    </div>
                  </div>
                  <div className="flex gap-4 items-start">
                    <div className="w-8 h-8 rounded-full bg-indigo-500/10 text-indigo-400 flex items-center justify-center font-bold text-sm shrink-0">2</div>
                    <div>
                      <h4 className="font-medium text-zinc-200">Chin Level Check</h4>
                      <p className="text-sm text-zinc-500">Looking down breaks connection. AI will alert if chin dips below neutral.</p>
                    </div>
                  </div>
                </div>
             </div>
             
             <div className="bg-zinc-900/50 border border-zinc-800 rounded-2xl p-4 md:p-6">
               <h3 className="text-lg font-semibold text-white mb-2">Recent Insights</h3>
               <ul className="space-y-3">
                 {latest.keyTakeaways && latest.keyTakeaways.length > 0 ? latest.keyTakeaways.map((k, i) => (
                   <li key={i} className="flex items-center gap-2 text-sm text-zinc-400">
                     <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"></span>
                     {k}
                   </li>
                 )) : (
                     <li className="text-sm text-zinc-500 italic">No specific takeaways generated for this session.</li>
                 )}
                 <li className="flex items-center gap-2 text-sm text-zinc-400 pt-2 border-t border-zinc-800 mt-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 shrink-0"></span>
                    Trend: Pace is {paceDiff > 0 ? 'up' : 'down'} {Math.abs(paceDiff)}wpm from previous
                 </li>
               </ul>
             </div>
          </div>
        </div>

        {/* Sidebar Stats */}
        <div className="space-y-6">
          <div className="bg-zinc-900/50 border border-zinc-800 rounded-2xl p-4 md:p-6 flex flex-col items-center justify-center min-h-[300px]">
            <h3 className="text-lg font-semibold text-white mb-6 self-start">Current Signature</h3>
            <div className="w-full h-[250px]">
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart cx="50%" cy="50%" outerRadius="70%" data={radarData}>
                  <PolarGrid stroke="#27272a" />
                  <PolarAngleAxis dataKey="subject" tick={{ fill: '#a1a1aa', fontSize: 12 }} />
                  <PolarRadiusAxis angle={30} domain={[0, 100]} tick={false} axisLine={false} />
                  <Radar name="User" dataKey="A" stroke="#818cf8" strokeWidth={2} fill="#818cf8" fillOpacity={0.3} />
                </RadarChart>
              </ResponsiveContainer>
            </div>
            <div className="text-center mt-4">
               <div className="text-3xl font-bold text-white">{overallScore}<span className="text-lg text-zinc-500 font-normal">/100</span></div>
               <div className="text-xs text-zinc-500 uppercase tracking-widest mt-1">Orator Score</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
