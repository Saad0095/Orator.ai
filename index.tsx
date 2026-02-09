
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';

// Global suppression of TFLite/MediaPipe informational logs
const originalConsoleInfo = console.info;
const originalConsoleLog = console.log;
const originalConsoleWarn = console.warn;
const originalConsoleError = console.error;

const shouldSuppress = (args: any[]) => {
  const combined = args.map(a => String(a)).join(' ');
  return combined.includes('TensorFlow Lite') || 
         combined.includes('XNNPACK') || 
         combined.includes('delegate for CPU');
};

console.info = (...args) => {
  if (!shouldSuppress(args)) originalConsoleInfo.apply(console, args);
};

console.log = (...args) => {
  if (!shouldSuppress(args)) originalConsoleLog.apply(console, args);
};

console.warn = (...args) => {
  if (!shouldSuppress(args)) originalConsoleWarn.apply(console, args);
};

console.error = (...args) => {
  if (!shouldSuppress(args)) originalConsoleError.apply(console, args);
};

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
