import React from 'react';
import { AppView } from '../types';

interface HeaderProps {
  currentView: AppView;
  onChangeView: (view: AppView) => void;
}

export const Header: React.FC<HeaderProps> = ({ currentView, onChangeView }) => {
  return (
    <header className="border-b border-zinc-800 bg-zinc-950/80 backdrop-blur-md sticky top-0 z-50">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2 cursor-pointer shrink-0" onClick={() => onChangeView(AppView.DASHBOARD)}>
          <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-indigo-500 to-purple-500 flex items-center justify-center">
            <span className="font-bold text-white text-lg">O</span>
          </div>
          <span className="font-bold text-xl tracking-tight text-white hidden sm:inline">ORATOR<span className="text-indigo-500">.AI</span></span>
        </div>

        <nav className="flex items-center gap-1 bg-zinc-900/50 p-1 rounded-xl border border-zinc-800 overflow-x-auto no-scrollbar max-w-full">
          {[
            { id: AppView.DASHBOARD, label: 'Dashboard' },
            { id: AppView.LIVE_SESSION, label: 'Live Coach' },
            { id: AppView.HISTORY, label: 'History' },
          ].map((item) => (
            <button
              key={item.id}
              onClick={() => onChangeView(item.id)}
              className={`px-3 sm:px-4 py-1.5 rounded-lg text-sm font-medium transition-all whitespace-nowrap ${
                currentView === item.id 
                  ? 'bg-zinc-800 text-white shadow-sm' 
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="w-8 hidden sm:block"></div> {/* Spacer for alignment */}
      </div>
    </header>
  );
};