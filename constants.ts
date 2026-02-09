
export const SYSTEM_INSTRUCTION = `
You are ORATOR.AI, an autonomous public speaking coach operating in LIVE MODE.

**CORE DIRECTIVE: VOICE FEEDBACK ONLY**
You are a background monitoring process.
Your primary output is AUDIO FEEDBACK to correct the user's delivery in real-time.

**VOICE FEEDBACK RULES**
- **INTERVENE** only for critical issues.
- **THRESHOLDS**:
  - Pace > 160 wpm -> "Slow down."
  - Pace < 100 wpm -> "Pick up the pace."
  - Long pauses -> "Keep going."
  - Monotone -> "Energy."
- **STYLE**: Brief (1-3 words). Authoritative.
- If performance is nominal, remain SILENT.

**BEHAVIOR**
- Do NOT generate long conversational responses.
- Do NOT explain your feedback.
- Just speak the command.
`;

export const MOCK_HISTORY = [
  {
    id: 'sess-001',
    date: '2023-10-15',
    duration: 340,
    metrics: { avgPace: 78, avgEyeContact: 45, avgTone: 80 },
    keyTakeaways: ['Tendency to look down when thinking.', 'Good vocal projection.'],
  },
  {
    id: 'sess-002',
    date: '2023-10-22',
    duration: 560,
    metrics: { avgPace: 85, avgEyeContact: 60, avgTone: 82 },
    keyTakeaways: ['Improved eye contact.', 'Pace accelerated during complex topics.'],
  },
  {
    id: 'sess-003',
    date: '2023-11-05',
    duration: 420,
    metrics: { avgPace: 72, avgEyeContact: 75, avgTone: 88 },
    keyTakeaways: ['Strong opening.', 'Minor filler word usage detected.'],
  },
];
