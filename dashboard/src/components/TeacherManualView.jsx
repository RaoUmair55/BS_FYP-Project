import React, { useState } from 'react';
import {
    BookOpen,
    Sparkles,
    Printer,
    ArrowRight,
    ClipboardList,
    Radio,
    ShieldCheck,
    FileCheck2,
    FileBarChart2,
    CheckCircle2
} from 'lucide-react';

const MANUAL_STEPS = [
    {
        num: 1,
        id: 'step-create',
        title: 'Create or Schedule an Exam',
        subtitle: 'Configure mode, timing, question paper, and allowed tools',
        tab: 'exams',
        cta: 'Open My Exams',
        icon: ClipboardList,
        color: '#1F51D6',
        bullets: [
            'Go to My Exams in the left sidebar and click "Create New Exam".',
            'Choose Remote Online Exam (full AI webcam + optional secondary phone camera) or On-Campus Lab Exam (skips front camera/mic; enforces app whitelist, USB block & single monitor).',
            'Set Initial Status to Active (Immediate), Draft, or Scheduled (Auto-Start Later) — scheduled exams open automatically at the exact start time and end automatically after the set duration.',
            'Upload a PDF or DOCX question paper and optionally whitelist permitted tools (e.g., Word, VS Code, Calculator).'
        ],
        diagram: (
            <svg viewBox="0 0 360 155" style={{ width: '100%', height: 'auto', display: 'block' }} aria-label="Create exam workflow diagram">
                <rect x="6" y="8" width="348" height="139" rx="10" fill="var(--bg-base)" stroke="var(--border-color)" strokeWidth="1.2" />
                <rect x="20" y="22" width="110" height="44" rx="8" fill="rgba(31,81,214,0.10)" stroke="#1F51D6" strokeWidth="1.4" />
                <text x="75" y="40" textAnchor="middle" fontSize="10" fontWeight="700" fill="#1F51D6">1. Exam Mode</text>
                <text x="75" y="54" textAnchor="middle" fontSize="8.5" fill="var(--text-muted)">Online / Lab</text>
                <path d="M132 44 L148 44" stroke="#1F51D6" strokeWidth="1.6" />
                <rect x="150" y="22" width="94" height="44" rx="8" fill="var(--bg-surface)" stroke="var(--border-color)" strokeWidth="1.2" />
                <text x="197" y="40" textAnchor="middle" fontSize="10" fontWeight="700" fill="var(--text-main)">2. Paper</text>
                <text x="197" y="54" textAnchor="middle" fontSize="8.5" fill="var(--text-muted)">PDF / DOCX</text>
                <path d="M246 44 L262 44" stroke="#1F51D6" strokeWidth="1.6" />
                <rect x="264" y="22" width="76" height="44" rx="8" fill="rgba(21,128,61,0.10)" stroke="#15803D" strokeWidth="1.4" />
                <text x="302" y="40" textAnchor="middle" fontSize="10" fontWeight="700" fill="#15803D">3. Code</text>
                <text x="302" y="54" textAnchor="middle" fontSize="8.5" fill="#15803D">EXAM-XXXX</text>
                <rect x="20" y="82" width="320" height="50" rx="8" fill="var(--bg-surface)" stroke="var(--border-color)" strokeWidth="1.2" />
                <text x="34" y="102" fontSize="9.5" fontWeight="700" fill="var(--text-main)">Schedule Options:</text>
                <rect x="135" y="91" width="60" height="18" rx="9" fill="rgba(21,128,61,0.12)" />
                <text x="165" y="103" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#15803D">Active Now</text>
                <rect x="202" y="91" width="72" height="18" rx="9" fill="rgba(31,81,214,0.12)" />
                <text x="238" y="103" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#1F51D6">Scheduled</text>
                <rect x="281" y="91" width="48" height="18" rx="9" fill="var(--bg-muted)" />
                <text x="305" y="103" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="var(--text-muted)">Draft</text>
                <text x="34" y="122" fontSize="8.5" fill="var(--text-muted)">Auto-starts at exact Date/Time &amp; auto-submits when duration ends.</text>
            </svg>
        )
    },
    {
        num: 2,
        id: 'step-lobby',
        title: 'Share Exam Code & Release Paper',
        subtitle: 'Synchronized Waiting Lobby keeps every student fair',
        tab: 'exams',
        cta: 'Manage Active Exams',
        icon: Radio,
        color: '#B45309',
        bullets: [
            'Share the unique Exam Code (e.g., EXAM-101) with students. They launch the IntegrityFlow Candidate App, accept privacy consent, enter their Name & Roll #, and complete the 7-point self-check.',
            'When a question paper is attached, candidates enter the Waiting Lobby automatically — nobody sees the paper early.',
            'Once all candidates appear in your live roster, click "Release Paper" to unlock the exam simultaneously and start the countdown timer for everyone (late joining is automatically blocked).'
        ],
        diagram: (
            <svg viewBox="0 0 360 155" style={{ width: '100%', height: 'auto', display: 'block' }} aria-label="Lobby and paper release diagram">
                <rect x="6" y="8" width="348" height="139" rx="10" fill="var(--bg-base)" stroke="var(--border-color)" strokeWidth="1.2" />
                <rect x="20" y="24" width="96" height="52" rx="8" fill="var(--bg-surface)" stroke="var(--border-color)" strokeWidth="1.2" />
                <text x="68" y="44" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="var(--text-main)">Self-Check</text>
                <text x="68" y="59" textAnchor="middle" fontSize="8" fill="var(--text-muted)">Cam · Apps · USB</text>
                <path d="M118 50 L136 50" stroke="#B45309" strokeWidth="1.6" />
                <rect x="138" y="24" width="90" height="52" rx="8" fill="rgba(180,83,9,0.10)" stroke="#B45309" strokeWidth="1.4" />
                <text x="183" y="44" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#B45309">Waiting Lobby</text>
                <text x="183" y="59" textAnchor="middle" fontSize="8" fill="var(--text-muted)">Paper Locked</text>
                <path d="M230 50 L248 50" stroke="#15803D" strokeWidth="1.6" />
                <rect x="250" y="24" width="90" height="52" rx="8" fill="rgba(21,128,61,0.12)" stroke="#15803D" strokeWidth="1.5" />
                <text x="295" y="44" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#15803D">Release Paper</text>
                <text x="295" y="59" textAnchor="middle" fontSize="8" fill="#15803D">Timer Starts</text>
                <rect x="20" y="92" width="320" height="40" rx="8" fill="var(--bg-surface)" stroke="var(--border-color)" strokeWidth="1.2" />
                <text x="180" y="110" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="var(--text-main)">Zero Duplicate Sessions</text>
                <text x="180" y="124" textAnchor="middle" fontSize="8.5" fill="var(--text-muted)">Rejoining during self-check reuses the exact same session ID.</text>
            </svg>
        )
    },
    {
        num: 3,
        id: 'step-monitor',
        title: 'Monitor Live Alerts, Cameras & Chat',
        subtitle: 'Human-in-the-loop review with live risk scoring',
        tab: 'monitoring',
        cta: 'Open Live Desk',
        icon: ShieldCheck,
        color: '#C52828',
        bullets: [
            'As soon as an exam is active, LIVE PROCTORING links (Live Monitoring, Incident Center, Exam Chat) automatically appear in the sidebar.',
            'Use Priority Queue to triage the highest-risk students first, Webcam Grid to verify identities, and the Side Camera tab to review desk-side phone alerts.',
            'Click Confirm or Dismiss on any violation snapshot — the candidate’s 0–100 Exponential Decay Risk Score updates instantly.',
            'Use Exam Chat to reply to student inquiries or broadcast announcements, extend exam time (+N min), request a fresh identity photo, or end the exam cleanly.'
        ],
        diagram: (
            <svg viewBox="0 0 360 155" style={{ width: '100%', height: 'auto', display: 'block' }} aria-label="Live proctoring monitoring diagram">
                <rect x="6" y="8" width="348" height="139" rx="10" fill="var(--bg-base)" stroke="var(--border-color)" strokeWidth="1.2" />
                <rect x="20" y="22" width="110" height="110" rx="8" fill="var(--bg-surface)" stroke="var(--border-color)" strokeWidth="1.2" />
                <text x="30" y="39" fontSize="9.5" fontWeight="700" fill="var(--text-main)">Student Roster</text>
                <rect x="28" y="48" width="94" height="22" rx="5" fill="rgba(197,40,40,0.10)" />
                <text x="34" y="62" fontSize="8.5" fontWeight="700" fill="#C52828">Ali · Risk 78/100</text>
                <rect x="28" y="76" width="94" height="22" rx="5" fill="rgba(21,128,61,0.10)" />
                <text x="34" y="90" fontSize="8.5" fontWeight="700" fill="#15803D">Sara · Risk 0/100</text>
                <rect x="28" y="104" width="94" height="20" rx="5" fill="var(--bg-muted)" />
                <text x="34" y="117" fontSize="8" fill="var(--text-muted)">Live Timer &amp; Cam</text>
                <rect x="142" y="22" width="198" height="110" rx="8" fill="var(--bg-surface)" stroke="var(--border-color)" strokeWidth="1.2" />
                <text x="154" y="39" fontSize="9.5" fontWeight="700" fill="var(--text-main)">6 Live Views</text>
                <rect x="154" y="48" width="84" height="22" rx="5" fill="rgba(31,81,214,0.10)" />
                <text x="196" y="62" textAnchor="middle" fontSize="8.3" fontWeight="700" fill="#1F51D6">Priority Queue</text>
                <rect x="244" y="48" width="84" height="22" rx="5" fill="var(--bg-muted)" />
                <text x="286" y="62" textAnchor="middle" fontSize="8.3" fontWeight="600" fill="var(--text-main)">Webcam Grid</text>
                <rect x="154" y="76" width="84" height="22" rx="5" fill="rgba(180,83,9,0.10)" />
                <text x="196" y="90" textAnchor="middle" fontSize="8.3" fontWeight="700" fill="#B45309">Side Camera</text>
                <rect x="244" y="76" width="84" height="22" rx="5" fill="var(--bg-muted)" />
                <text x="286" y="90" textAnchor="middle" fontSize="8.3" fontWeight="600" fill="var(--text-main)">Exam Chat</text>
                <text x="154" y="118" fontSize="8.3" fontWeight="600" fill="#15803D">Confirm / Dismiss alerts · Extend Time</text>
            </svg>
        )
    },
    {
        num: 4,
        id: 'step-grade',
        title: 'Review Submissions, Diagrams & Export Marks',
        subtitle: 'Grade active and past exams in one organized tab',
        tab: 'submissions',
        cta: 'Open Submissions',
        icon: FileCheck2,
        color: '#15803D',
        bullets: [
            'Open Submissions in the sidebar — it shows all submissions from both active and completed (past) exams grouped by exam.',
            'Click any student row to view their Typed Answer, inline Diagram Whiteboard PNG (with Full Size zoom), and Attached Solution File.',
            'Assign Status (Graded, Left Undone / Incomplete, Flagged), enter Marks (e.g., 45/50), add a Teacher Note, and click Save Evaluation.',
            'Click "Export Marks CSV" to download an Excel-ready grade sheet for the selected exam or all exams.'
        ],
        diagram: (
            <svg viewBox="0 0 360 155" style={{ width: '100%', height: 'auto', display: 'block' }} aria-label="Submissions and grading diagram">
                <rect x="6" y="8" width="348" height="139" rx="10" fill="var(--bg-base)" stroke="var(--border-color)" strokeWidth="1.2" />
                <rect x="20" y="22" width="165" height="110" rx="8" fill="var(--bg-surface)" stroke="var(--border-color)" strokeWidth="1.2" />
                <text x="32" y="40" fontSize="9.5" fontWeight="700" fill="var(--text-main)">Student Submission</text>
                <text x="32" y="58" fontSize="8.5" fill="var(--text-muted)">• Typed Answer (copyable)</text>
                <text x="32" y="74" fontSize="8.5" fill="#1F51D6" fontWeight="600">• Diagram Whiteboard PNG</text>
                <text x="32" y="90" fontSize="8.5" fill="var(--text-muted)">• Attached File Download</text>
                <rect x="32" y="102" width="136" height="20" rx="5" fill="rgba(21,128,61,0.10)" />
                <text x="100" y="115" textAnchor="middle" fontSize="8.3" fontWeight="700" fill="#15803D">Past &amp; Active Exams</text>
                <rect x="197" y="22" width="143" height="110" rx="8" fill="var(--bg-surface)" stroke="#15803D" strokeWidth="1.3" />
                <text x="209" y="40" fontSize="9.5" fontWeight="700" fill="#15803D">Examiner Grading</text>
                <text x="209" y="58" fontSize="8.5" fill="var(--text-main)">Status: Graded / Undone</text>
                <text x="209" y="74" fontSize="8.5" fill="var(--text-main)">Marks: 46 / 50</text>
                <text x="209" y="90" fontSize="8.5" fill="var(--text-muted)">Note: Clear UML diagram</text>
                <rect x="209" y="102" width="118" height="20" rx="5" fill="#1F51D6" />
                <text x="268" y="115" textAnchor="middle" fontSize="8.3" fontWeight="700" fill="#FFFFFF">Export Marks CSV</text>
            </svg>
        )
    },
    {
        num: 5,
        id: 'step-reports',
        title: 'Post-Exam Reports & System Administration',
        subtitle: 'Audit trails, integrity summaries, and Cloudinary storage sync',
        tab: 'history',
        cta: 'Open Reports & Analytics',
        icon: FileBarChart2,
        color: '#1F51D6',
        bullets: [
            'Open Reports & Analytics to inspect completed exam summaries, average risk scores, violation distributions, and late offline evidence.',
            'Administrators can also open System Administration to view 14-day trends, manage teacher roles (RBAC), export immutable Audit Logs as CSV, and click "Sync Storage" to keep Cloudinary & MongoDB counts 100% aligned.',
            'Use Chrome’s Back & Forward buttons anytime to jump between tabs and reports.'
        ],
        diagram: (
            <svg viewBox="0 0 360 155" style={{ width: '100%', height: 'auto', display: 'block' }} aria-label="Reports and system admin diagram">
                <rect x="6" y="8" width="348" height="139" rx="10" fill="var(--bg-base)" stroke="var(--border-color)" strokeWidth="1.2" />
                <rect x="20" y="24" width="152" height="106" rx="8" fill="var(--bg-surface)" stroke="var(--border-color)" strokeWidth="1.2" />
                <text x="32" y="42" fontSize="9.5" fontWeight="700" fill="#1F51D6">Reports &amp; Analytics</text>
                <text x="32" y="60" fontSize="8.5" fill="var(--text-muted)">• Risk Distribution Chart</text>
                <text x="32" y="76" fontSize="8.5" fill="var(--text-muted)">• Violation Type Breakdown</text>
                <text x="32" y="92" fontSize="8.5" fill="var(--text-muted)">• Per-Student Session Log</text>
                <text x="32" y="112" fontSize="8.5" fontWeight="600" fill="var(--text-main)">Full Evidence Transparency</text>
                <rect x="186" y="24" width="154" height="106" rx="8" fill="var(--bg-surface)" stroke="var(--border-color)" strokeWidth="1.2" />
                <text x="198" y="42" fontSize="9.5" fontWeight="700" fill="var(--text-main)">Admin Console</text>
                <text x="198" y="60" fontSize="8.5" fill="var(--text-muted)">• Evidence &amp; Sync Storage</text>
                <text x="198" y="76" fontSize="8.5" fill="var(--text-muted)">• Audit Log CSV Export</text>
                <text x="198" y="92" fontSize="8.5" fill="var(--text-muted)">• User Role Management</text>
                <text x="198" y="112" fontSize="8.5" fontWeight="600" fill="#15803D">Cloudinary + MongoDB Sync</text>
            </svg>
        )
    }
];

export default function TeacherManualView({ onNavigateTab, onStartSpotlightTour }) {
    const [activeStepNum, setActiveStepNum] = useState(1);

    const handleSelectStep = (step) => {
        setActiveStepNum(step.num);
        const el = document.getElementById(step.id);
        if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    };

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {/* Header */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
                <div>
                    <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 700, color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '9px' }}>
                        <BookOpen size={21} color="var(--primary)" />
                        <span>Teacher Dashboard User Manual</span>
                    </h2>
                    <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--text-muted)' }}>
                        Visual step-by-step guide to creating exams, proctoring candidates, and grading submissions.
                    </p>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    {onStartSpotlightTour && (
                        <button
                            type="button"
                            className="md-btn md-btn-primary"
                            onClick={onStartSpotlightTour}
                            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                        >
                            <Sparkles size={14} />
                            <span>Start Interactive Tour</span>
                        </button>
                    )}
                    <button
                        type="button"
                        className="md-btn md-btn-outlined"
                        onClick={() => window.print()}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                    >
                        <Printer size={14} />
                        <span>Print / Save PDF</span>
                    </button>
                </div>
            </div>

            {/* Interactive Master Visual Flow Diagram */}
            <section style={{
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-color)',
                borderRadius: '12px',
                padding: '16px 18px'
            }}>
                <div style={{ fontSize: '12px', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--primary)', marginBottom: '10px' }}>
                    Complete Examiner Workflow — Click Any Step to Jump
                </div>
                <svg viewBox="0 0 980 124" style={{ width: '100%', height: 'auto', display: 'block' }} role="img" aria-label="5-step teacher workflow diagram">
                    {MANUAL_STEPS.map((s, idx) => {
                        const x = 10 + idx * 194;
                        const isSelected = activeStepNum === s.num;
                        return (
                            <g key={s.id} style={{ cursor: 'pointer' }} onClick={() => handleSelectStep(s)}>
                                {idx > 0 && (
                                    <g>
                                        <line x1={x - 20} y1="62" x2={x - 3} y2="62" stroke="var(--primary)" strokeWidth="2" />
                                        <polygon points={`${x - 3},57 ${x - 3},67 ${x + 3},62`} fill="var(--primary)" />
                                    </g>
                                )}
                                <rect
                                    x={x + 4}
                                    y="14"
                                    width="168"
                                    height="96"
                                    rx="12"
                                    fill={isSelected ? 'var(--primary-soft)' : 'var(--bg-base)'}
                                    stroke={isSelected ? 'var(--primary)' : 'var(--border-color)'}
                                    strokeWidth={isSelected ? '2' : '1.2'}
                                />
                                <circle cx={x + 28} cy="38" r="12" fill={s.color} />
                                <text x={x + 28} y="42" textAnchor="middle" fill="#FFFFFF" fontSize="11" fontWeight="800">{s.num}</text>
                                <text x={x + 48} y="42" fontSize="11.5" fontWeight="700" fill="var(--text-main)">
                                    {s.num === 1 ? 'Create Exam' : s.num === 2 ? 'Share & Release' : s.num === 3 ? 'Monitor Live' : s.num === 4 ? 'Grade & CSV' : 'Reports & Admin'}
                                </text>
                                <text x={x + 18} y="66" fontSize="9.5" fill="var(--text-muted)">
                                    {s.num === 1 ? 'Online / Lab / Schedule' : s.num === 2 ? 'Lobby -> Unlock Paper' : s.num === 3 ? 'Queue, Grid, Side Cam' : s.num === 4 ? 'Answers, Diagrams, Marks' : 'Analytics & Storage Sync'}
                                </text>
                                <text x={x + 18} y="92" fontSize="9" fontWeight="700" fill={s.color}>
                                    View Step {s.num} &rarr;
                                </text>
                            </g>
                        );
                    })}
                </svg>
            </section>

            {/* Step-by-Step Illustrated Cards */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                {MANUAL_STEPS.map((step) => {
                    const Icon = step.icon;
                    const isFocused = activeStepNum === step.num;
                    return (
                        <article
                            key={step.id}
                            id={step.id}
                            onClick={() => setActiveStepNum(step.num)}
                            style={{
                                background: 'var(--bg-surface)',
                                border: isFocused ? `1.5px solid ${step.color}` : '1px solid var(--border-color)',
                                borderRadius: '12px',
                                padding: '18px 20px',
                                display: 'grid',
                                gridTemplateColumns: 'minmax(0, 1.35fr) minmax(260px, 1fr)',
                                gap: '20px',
                                alignItems: 'center',
                                transition: 'border-color 0.2s ease'
                            }}
                        >
                            <div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
                                    <span style={{
                                        width: '30px',
                                        height: '30px',
                                        borderRadius: '8px',
                                        background: `${step.color}18`,
                                        color: step.color,
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        fontWeight: 800,
                                        fontSize: '13px'
                                    }}>
                                        <Icon size={16} />
                                    </span>
                                    <div>
                                        <div style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: step.color }}>
                                            Step {step.num} of 5
                                        </div>
                                        <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: 'var(--text-main)' }}>
                                            {step.title}
                                        </h3>
                                    </div>
                                </div>
                                <p style={{ margin: '0 0 12px', fontSize: '12.5px', color: 'var(--text-muted)' }}>
                                    {step.subtitle}
                                </p>

                                <div style={{ display: 'flex', flexDirection: 'column', gap: '7px', marginBottom: '14px' }}>
                                    {step.bullets.map((b, i) => (
                                        <div key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', fontSize: '13px', lineHeight: 1.5, color: 'var(--text-main)' }}>
                                            <CheckCircle2 size={14} color={step.color} style={{ marginTop: '3px', flexShrink: 0 }} />
                                            <span>{b}</span>
                                        </div>
                                    ))}
                                </div>

                                {onNavigateTab && (
                                    <button
                                        type="button"
                                        className="md-btn md-btn-outlined md-btn-sm"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            onNavigateTab(step.tab);
                                        }}
                                        style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '12.5px' }}
                                    >
                                        <span>{step.cta}</span>
                                        <ArrowRight size={13} />
                                    </button>
                                )}
                            </div>

                            <div>{step.diagram}</div>
                        </article>
                    );
                })}
            </div>
        </div>
    );
}
