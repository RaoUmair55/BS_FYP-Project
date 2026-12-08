import React, { useState, useEffect, useCallback } from 'react';
import {
    Sparkles,
    ClipboardList,
    FileCheck2,
    FileBarChart2,
    Search,
    HelpCircle,
    X,
    ChevronLeft,
    ChevronRight,
    CheckCircle2
} from 'lucide-react';
import ModalPortal from './ModalPortal';

const STEPS = [
    {
        id: 'dashboard',
        selector: '[data-tour="nav-dashboard"]',
        placement: 'right',
        badge: 'Step 1 of 6',
        title: 'Live Examiner Dashboard',
        icon: Sparkles,
        description:
            'This is your command desk. When no exam is running it stays in Standby; as soon as an exam becomes active, Live Monitoring, Incident Center, and Exam Chat unlock automatically in the sidebar.',
        tip: 'All AI checks run locally on the candidate PC & phone — no continuous video is recorded.',
        targetTab: 'monitoring'
    },
    {
        id: 'exams',
        selector: '[data-tour="nav-exams"]',
        placement: 'right',
        badge: 'Step 2 of 6',
        title: 'Create & Schedule Exams',
        icon: ClipboardList,
        description:
            'Open "My Exams" to create a Remote Online or On-Campus Lab exam, upload a PDF/DOCX question paper, configure permitted software, or schedule an exam to auto-start and auto-end at an exact time.',
        tip: 'Share the generated Exam Code with students so they can join from the IntegrityFlow desktop app.',
        targetTab: 'exams'
    },
    {
        id: 'submissions',
        selector: '[data-tour="nav-submissions"]',
        placement: 'right',
        badge: 'Step 3 of 6',
        title: 'Grade Submissions & Export Marks',
        icon: FileCheck2,
        description:
            'View every student submission for both active and past exams — including typed answers, drawn Diagram Whiteboard PNGs, and attached files. Assign marks, mark status (Graded / Left Undone / Flagged), add teacher notes, and export Marks as CSV.',
        tip: 'Click any student row inside Submissions to open the side-by-side answer & grading panel.',
        targetTab: 'submissions'
    },
    {
        id: 'reports',
        selector: '[data-tour="nav-reports"]',
        placement: 'right',
        badge: 'Step 4 of 6',
        title: 'Reports & Post-Exam Analytics',
        icon: FileBarChart2,
        description:
            'Review completed exam summaries, risk-score distributions, confirmed vs. dismissed violations, and full session evidence trails.',
        tip: 'Browser Back & Forward buttons work natively across every tab and exam report.',
        targetTab: 'history'
    },
    {
        id: 'search',
        selector: '[data-tour="header-search"]',
        placement: 'bottom',
        badge: 'Step 5 of 6',
        title: 'Instant Global Search',
        icon: Search,
        description:
            'Jump straight to any active candidate, exam code, or recent alert from anywhere in the dashboard.',
        tip: 'During a live exam, type a roll number to open that student’s evidence immediately.',
        targetTab: null
    },
    {
        id: 'guide',
        selector: '[data-tour="header-guide"]',
        placement: 'bottom-left',
        badge: 'Step 6 of 6',
        title: 'Replay Guide Anytime',
        icon: HelpCircle,
        description:
            'That’s everything you need! You can reopen this interactive walkthrough anytime by clicking this Quick Guide button in the top bar.',
        tip: 'Click "Finish Tour" to start using IntegrityFlow.',
        targetTab: 'exams'
    }
];

const POPOVER_WIDTH = 360;
const POPOVER_HEIGHT_EST = 250;
const PAD = 8;

export default function TeacherOnboardingTour({ isOpen, onClose, onComplete, onNavigateTab }) {
    const [stepIndex, setStepIndex] = useState(0);
    const [rect, setRect] = useState(null);

    const step = STEPS[stepIndex];

    const measureTarget = useCallback(() => {
        if (!isOpen || !step?.selector) {
            setRect(null);
            return;
        }
        const el = document.querySelector(step.selector);
        if (!el) {
            setRect(null);
            return;
        }
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) {
            setRect(null);
            return;
        }
        setRect({
            top: r.top - PAD,
            left: r.left - PAD,
            width: r.width + PAD * 2,
            height: r.height + PAD * 2
        });
    }, [isOpen, step]);

    useEffect(() => {
        if (isOpen) {
            setStepIndex(0);
        }
    }, [isOpen]);

    useEffect(() => {
        if (!isOpen) return;
        measureTarget();
        const t = setTimeout(measureTarget, 120);
        window.addEventListener('resize', measureTarget);
        window.addEventListener('scroll', measureTarget, true);
        return () => {
            clearTimeout(t);
            window.removeEventListener('resize', measureTarget);
            window.removeEventListener('scroll', measureTarget, true);
        };
    }, [isOpen, stepIndex, measureTarget]);

    useEffect(() => {
        if (!isOpen) return;
        const handleKey = (e) => {
            if (e.key === 'Escape') onClose?.();
            if (e.key === 'ArrowRight' && stepIndex < STEPS.length - 1) goToStep(stepIndex + 1);
            if (e.key === 'ArrowLeft' && stepIndex > 0) goToStep(stepIndex - 1);
        };
        window.addEventListener('keydown', handleKey);
        return () => window.removeEventListener('keydown', handleKey);
    }, [isOpen, stepIndex, onClose]);

    if (!isOpen) return null;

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

    // Compute smart viewport-clamped popover coordinates next to highlighted element
    const computePopoverStyle = () => {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const width = Math.min(POPOVER_WIDTH, vw - 28);

        if (!rect || vw < 720) {
            return {
                top: '50%',
                left: '50%',
                transform: 'translate(-50%, -50%)',
                width: `${width}px`
            };
        }

        let top = rect.top;
        let left = rect.left + rect.width + 16;

        if (step.placement === 'bottom') {
            top = rect.top + rect.height + 14;
            left = rect.left;
        } else if (step.placement === 'bottom-left') {
            top = rect.top + rect.height + 14;
            left = rect.left + rect.width - width;
        } else if (left + width > vw - 16) {
            left = rect.left - width - 16;
        }

        // Clamp safely inside viewport
        left = Math.max(14, Math.min(vw - width - 14, left));
        top = Math.max(14, Math.min(vh - POPOVER_HEIGHT_EST - 20, top));

        return {
            top: `${top}px`,
            left: `${left}px`,
            width: `${width}px`
        };
    };

    return (
        <ModalPortal>
            {/* Click-catcher backdrop */}
            <div
                style={{
                    position: 'fixed',
                    inset: 0,
                    zIndex: 11990,
                    background: rect ? 'transparent' : 'rgba(14, 15, 18, 0.56)',
                    pointerEvents: 'auto'
                }}
                onClick={onClose}
            />

            {/* Illuminated Spotlight Cutout Ring */}
            {rect && (
                <div
                    aria-hidden="true"
                    style={{
                        position: 'fixed',
                        top: `${rect.top}px`,
                        left: `${rect.left}px`,
                        width: `${rect.width}px`,
                        height: `${rect.height}px`,
                        borderRadius: '12px',
                        boxShadow: '0 0 0 9999px rgba(14, 15, 18, 0.58), 0 0 0 2.5px #3B6AF0, 0 0 24px rgba(59, 106, 240, 0.45)',
                        zIndex: 11995,
                        pointerEvents: 'none',
                        transition: 'top 0.28s cubic-bezier(0.16, 1, 0.3, 1), left 0.28s cubic-bezier(0.16, 1, 0.3, 1), width 0.28s cubic-bezier(0.16, 1, 0.3, 1), height 0.28s cubic-bezier(0.16, 1, 0.3, 1)'
                    }}
                />
            )}

            {/* Floating Step Popover Card */}
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="onboarding-tour-title"
                onClick={(e) => e.stopPropagation()}
                style={{
                    position: 'fixed',
                    ...computePopoverStyle(),
                    zIndex: 12000,
                    background: 'var(--bg-surface)',
                    border: '1px solid var(--border-color)',
                    borderRadius: '14px',
                    boxShadow: '0 20px 52px rgba(0, 0, 0, 0.32)',
                    overflow: 'hidden',
                    transition: 'top 0.28s cubic-bezier(0.16, 1, 0.3, 1), left 0.28s cubic-bezier(0.16, 1, 0.3, 1)'
                }}
            >
                {/* Header */}
                <div style={{
                    padding: '14px 16px 12px',
                    borderBottom: '1px solid var(--border-color)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px'
                }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <div style={{
                            width: '34px',
                            height: '34px',
                            borderRadius: '9px',
                            background: 'var(--primary-soft)',
                            color: 'var(--primary)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0
                        }}>
                            <Icon size={17} />
                        </div>
                        <div>
                            <div style={{ fontSize: '10.5px', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--primary)' }}>
                                {step.badge}
                            </div>
                            <h3 id="onboarding-tour-title" style={{ margin: '1px 0 0', fontSize: '15px', fontWeight: 700, color: 'var(--text-main)' }}>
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
                            border: 'none',
                            color: 'var(--text-muted)',
                            cursor: 'pointer',
                            padding: '4px',
                            borderRadius: '6px',
                            display: 'inline-flex'
                        }}
                    >
                        <X size={16} />
                    </button>
                </div>

                {/* Body */}
                <div style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <p style={{ margin: 0, fontSize: '13px', lineHeight: 1.55, color: 'var(--text-main)' }}>
                        {step.description}
                    </p>
                    <div style={{
                        fontSize: '12px',
                        lineHeight: 1.45,
                        color: 'var(--text-muted)',
                        background: 'var(--bg-base)',
                        border: '1px solid var(--border-color)',
                        borderRadius: '8px',
                        padding: '8px 10px'
                    }}>
                        {step.tip}
                    </div>
                </div>

                {/* Footer */}
                <div style={{
                    padding: '11px 16px',
                    borderTop: '1px solid var(--border-color)',
                    background: 'var(--bg-base)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '8px'
                }}>
                    <button
                        type="button"
                        onClick={onClose}
                        style={{
                            background: 'transparent',
                            border: 'none',
                            color: 'var(--text-muted)',
                            fontSize: '12.5px',
                            fontWeight: 600,
                            cursor: 'pointer',
                            padding: '4px 6px'
                        }}
                    >
                        Skip Tour
                    </button>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        {!isFirst && (
                            <button
                                type="button"
                                className="md-btn md-btn-outlined md-btn-sm"
                                onClick={() => goToStep(stepIndex - 1)}
                                style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', padding: '5px 10px', fontSize: '12.5px' }}
                            >
                                <ChevronLeft size={14} />
                                <span>Back</span>
                            </button>
                        )}
                        {isLast ? (
                            <button
                                type="button"
                                className="md-btn md-btn-primary md-btn-sm"
                                onClick={onComplete}
                                style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '6px 12px', fontSize: '12.5px' }}
                            >
                                <CheckCircle2 size={14} />
                                <span>Finish Tour</span>
                            </button>
                        ) : (
                            <button
                                type="button"
                                className="md-btn md-btn-primary md-btn-sm"
                                onClick={() => goToStep(stepIndex + 1)}
                                style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', padding: '6px 12px', fontSize: '12.5px' }}
                            >
                                <span>Next</span>
                                <ChevronRight size={14} />
                            </button>
                        )}
                    </div>
                </div>
            </div>
        </ModalPortal>
    );
}
