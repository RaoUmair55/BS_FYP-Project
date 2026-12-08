import React, { useState, useEffect } from 'react';
import {
    Sparkles,
    ClipboardList,
    Radio,
    FileCheck2,
    FileBarChart2,
    X,
    ChevronLeft,
    ChevronRight,
    CheckCircle2
} from 'lucide-react';
import ModalPortal from './ModalPortal';

const STEPS = [
    {
        id: 'welcome',
        badge: 'Step 1 of 5',
        title: 'Welcome to IntegrityFlow',
        subtitle: 'Privacy-first AI exam proctoring & assessment',
        icon: Sparkles,
        accent: 'var(--primary)',
        bg: 'var(--primary-soft)',
        description:
            'IntegrityFlow lets you create secure exams, monitor candidates in real time without recording continuous video, and grade submissions in one unified workspace.',
        highlights: [
            'All AI checks (head pose, phone detection, app blocking, USB scan) run locally on the candidate PC & phone.',
            'AI flags suspicious events; you always make the final decision.',
            'You can skip this walkthrough anytime or reopen it from the top bar.'
        ],
        targetTab: null
    },
    {
        id: 'create-exam',
        badge: 'Step 2 of 5',
        title: 'Create or Schedule an Exam',
        subtitle: 'Open "My Exams" in the sidebar',
        icon: ClipboardList,
        accent: 'var(--primary)',
        bg: 'var(--primary-soft)',
        description:
            'Click "Create New Exam" to configure a Remote Online exam or an On-Campus Lab exam (which automatically skips front camera and mic checks).',
        highlights: [
            'Upload a PDF/DOCX question paper — candidates automatically wait in the Lobby until you release it.',
            'Choose "Scheduled" to auto-start at an exact date & time and auto-end when duration expires.',
            'Optionally whitelist allowed tools (Word, VS Code, Calculator) or require a secondary phone camera.'
        ],
        targetTab: 'exams'
    },
    {
        id: 'live-monitoring',
        badge: 'Step 3 of 5',
        title: 'Monitor Live & Control the Exam',
        subtitle: 'Unlocks automatically when an exam is Active',
        icon: Radio,
        accent: 'var(--warning)',
        bg: 'var(--warning-soft)',
        description:
            'Share the generated Exam Code with students. Once active, Live Monitoring, Incident Center, and Exam Chat appear automatically in the sidebar.',
        highlights: [
            'Click "Release Paper" to unlock the exam simultaneously for all candidates in the Lobby.',
            'Review the Priority Queue, Webcam Grid, and Side-Camera tab; confirm or dismiss alerts to adjust risk scores.',
            'Use Exam Chat for two-way inquiries, broadcast announcements, extend time, or end the exam.'
        ],
        targetTab: 'monitoring'
    },
    {
        id: 'submissions',
        badge: 'Step 4 of 5',
        title: 'Grade Submissions & Export Marks',
        subtitle: 'Open "Submissions" in the sidebar',
        icon: FileCheck2,
        accent: 'var(--success)',
        bg: 'var(--success-soft)',
        description:
            'Every candidate submission — including typed answers, attached files, and drawn Diagram Whiteboard PNGs — is grouped by exam for both active and completed exams.',
        highlights: [
            'Click any student row to inspect their typed answer, whiteboard diagram, and attached solution file.',
            'Assign Marks, set status (Graded, Left Undone, Flagged), and save Teacher Notes.',
            'Click "Export Marks CSV" to download an Excel-ready grade sheet.'
        ],
        targetTab: 'submissions'
    },
    {
        id: 'reports',
        badge: 'Step 5 of 5',
        title: 'Review Post-Exam Integrity Reports',
        subtitle: 'Open "Reports & Analytics" in the sidebar',
        icon: FileBarChart2,
        accent: 'var(--primary)',
        bg: 'var(--primary-soft)',
        description:
            'After an exam ends, open any completed exam summary to inspect risk distributions, violation breakdowns, late offline evidence, and candidate timelines.',
        highlights: [
            'Use your browser Back and Forward buttons anytime to move between dashboard views.',
            'You are ready to create your first exam!'
        ],
        targetTab: 'history'
    }
];

export default function TeacherOnboardingTour({ isOpen, onClose, onComplete, onNavigateTab }) {
    const [stepIndex, setStepIndex] = useState(0);

    useEffect(() => {
        if (isOpen) {
            setStepIndex(0);
        }
    }, [isOpen]);

    useEffect(() => {
        if (!isOpen) return;
        const handleKey = (e) => {
            if (e.key === 'Escape') {
                onClose?.();
            }
        };
        window.addEventListener('keydown', handleKey);
        return () => window.removeEventListener('keydown', handleKey);
    }, [isOpen, onClose]);

    if (!isOpen) return null;

    const step = STEPS[stepIndex];
    const Icon = step.icon;
    const isFirst = stepIndex === 0;
    const isLast = stepIndex === STEPS.length - 1;

    const goToStep = (nextIdx) => {
        const clamped = Math.max(0, Math.min(STEPS.length - 1, nextIdx));
        setStepIndex(clamped);
        const target = STEPS[clamped].targetTab;
        if (target && onNavigateTab) {
            onNavigateTab(target);
        }
    };

    const handleFinish = () => {
        onComplete?.();
    };

    return (
        <ModalPortal>
            <div
                style={{
                    position: 'fixed',
                    inset: 0,
                    background: 'rgba(14, 15, 18, 0.56)',
                    backdropFilter: 'blur(6px)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '20px',
                    zIndex: 12000
                }}
                onClick={onClose}
            >
                <div
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="onboarding-tour-title"
                    onClick={(e) => e.stopPropagation()}
                    style={{
                        width: 'min(100%, 540px)',
                        background: 'var(--bg-surface)',
                        border: '1px solid var(--border-color)',
                        borderRadius: '16px',
                        boxShadow: '0 24px 64px rgba(0, 0, 0, 0.28)',
                        overflow: 'hidden',
                        display: 'flex',
                        flexDirection: 'column'
                    }}
                >
                    {/* Header */}
                    <div style={{
                        padding: '18px 22px',
                        borderBottom: '1px solid var(--border-color)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '12px'
                    }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                            <div style={{
                                width: '40px',
                                height: '40px',
                                borderRadius: '10px',
                                background: step.bg,
                                color: step.accent,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flexShrink: 0
                            }}>
                                <Icon size={20} />
                            </div>
                            <div>
                                <div style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--primary)' }}>
                                    {step.badge} · Teacher Quick Guide
                                </div>
                                <h3 id="onboarding-tour-title" style={{ margin: '2px 0 0', fontSize: '17px', fontWeight: 700, color: 'var(--text-main)' }}>
                                    {step.title}
                                </h3>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={onClose}
                            title="Skip tour"
                            aria-label="Skip tour"
                            style={{
                                background: 'transparent',
                                border: '1px solid var(--border-color)',
                                borderRadius: '8px',
                                width: '32px',
                                height: '32px',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                color: 'var(--text-muted)',
                                cursor: 'pointer'
                            }}
                        >
                            <X size={16} />
                        </button>
                    </div>

                    {/* Body */}
                    <div style={{ padding: '20px 22px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                        <div style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--text-muted)' }}>
                            {step.subtitle}
                        </div>
                        <p style={{ margin: 0, fontSize: '13.5px', lineHeight: 1.6, color: 'var(--text-main)' }}>
                            {step.description}
                        </p>

                        <div style={{
                            background: 'var(--bg-base)',
                            border: '1px solid var(--border-color)',
                            borderRadius: '10px',
                            padding: '12px 14px',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '8px'
                        }}>
                            {step.highlights.map((item, i) => (
                                <div key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', fontSize: '12.5px', lineHeight: 1.5, color: 'var(--text-main)' }}>
                                    <CheckCircle2 size={14} color="var(--success)" style={{ marginTop: '3px', flexShrink: 0 }} />
                                    <span>{item}</span>
                                </div>
                            ))}
                        </div>

                        {/* Step Progress Dots */}
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', marginTop: '4px' }}>
                            {STEPS.map((s, idx) => (
                                <button
                                    key={s.id}
                                    type="button"
                                    onClick={() => goToStep(idx)}
                                    aria-label={`Go to step ${idx + 1}`}
                                    style={{
                                        width: idx === stepIndex ? '22px' : '7px',
                                        height: '7px',
                                        borderRadius: '999px',
                                        border: 'none',
                                        padding: 0,
                                        cursor: 'pointer',
                                        background: idx === stepIndex ? 'var(--primary)' : 'var(--border-color)',
                                        transition: 'all 0.2s ease'
                                    }}
                                />
                            ))}
                        </div>
                    </div>

                    {/* Footer */}
                    <div style={{
                        padding: '14px 22px',
                        borderTop: '1px solid var(--border-color)',
                        background: 'var(--bg-base)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '10px',
                        flexWrap: 'wrap'
                    }}>
                        <button
                            type="button"
                            onClick={onClose}
                            style={{
                                background: 'transparent',
                                border: 'none',
                                color: 'var(--text-muted)',
                                fontSize: '13px',
                                fontWeight: 600,
                                cursor: 'pointer',
                                padding: '6px 8px'
                            }}
                        >
                            Skip Tour
                        </button>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            {!isFirst && (
                                <button
                                    type="button"
                                    className="md-btn md-btn-outlined md-btn-sm"
                                    onClick={() => goToStep(stepIndex - 1)}
                                    style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                                >
                                    <ChevronLeft size={14} />
                                    <span>Back</span>
                                </button>
                            )}
                            {isLast ? (
                                <button
                                    type="button"
                                    className="md-btn md-btn-primary md-btn-sm"
                                    onClick={handleFinish}
                                    style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '7px 14px' }}
                                >
                                    <CheckCircle2 size={14} />
                                    <span>Get Started</span>
                                </button>
                            ) : (
                                <button
                                    type="button"
                                    className="md-btn md-btn-primary md-btn-sm"
                                    onClick={() => goToStep(stepIndex + 1)}
                                    style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '7px 14px' }}
                                >
                                    <span>Next</span>
                                    <ChevronRight size={14} />
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            </div>
        </ModalPortal>
    );
}
