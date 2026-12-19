import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  Lightbulb,
  RotateCcw,
  Sparkles,
  Square,
  Upload,
  Volume2,
} from 'lucide-react';
import type { StudyLessonDetail, UserProfile } from '../types';
import { api } from '../lib/api';
import { playFeedbackChime, playNarration, stopNarration } from '../lib/audio';
import { AppShell } from '../components/AppShell';
import {
  LoadingSpinner,
  ProgressBar,
  StreakPill,
  TactileButton,
  TactileCard,
  XpPill,
} from '../components/ui';

type LessonStage = 'intro' | 'quiz' | 'complete';

export default function StudyLessonPage() {
  const { lessonId } = useParams<{ lessonId: string }>();
  const navigate = useNavigate();

  const [lesson, setLesson] = useState<StudyLessonDetail | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [stage, setStage] = useState<LessonStage>('intro');
  const [isSpeaking, setIsSpeaking] = useState<boolean>(false);
  const speechTokenRef = useRef<number>(0);

  // Quiz state
  const [questionIndex, setQuestionIndex] = useState<number>(0);
  const [selectedOptionId, setSelectedOptionId] = useState<string | null>(null);
  const [showHint, setShowHint] = useState<boolean>(false);
  const [score, setScore] = useState<number>(0);

  // Completion state
  const [completing, setCompleting] = useState<boolean>(false);
  const [xpEarned, setXpEarned] = useState<number | null>(null);
  const [updatedProfile, setUpdatedProfile] = useState<UserProfile | null>(null);

  const stopAudioCleanly = () => {
    speechTokenRef.current += 1;
    stopNarration();
    setIsSpeaking(false);
  };

  const fetchLesson = async (id: string) => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getStudyLesson(id);
      setLesson(data);
      setStage('intro');
      setQuestionIndex(0);
      setSelectedOptionId(null);
      setShowHint(false);
      setScore(0);
      setXpEarned(null);
      setUpdatedProfile(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load this study lesson.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!lessonId) {
      setError('Missing lesson ID.');
      setLoading(false);
      return;
    }
    void fetchLesson(lessonId);
    return () => {
      speechTokenRef.current += 1;
      stopNarration();
    };
  }, [lessonId]);

  const handleToggleSpeech = async (text: string) => {
    playFeedbackChime('click');
    if (isSpeaking) {
      stopAudioCleanly();
      return;
    }
    const token = speechTokenRef.current + 1;
    speechTokenRef.current = token;
    stopNarration();
    setIsSpeaking(true);
    try {
      await playNarration(text, 'narrator');
    } finally {
      if (speechTokenRef.current === token) {
        setIsSpeaking(false);
      }
    }
  };

  const finalizeLesson = async (finalScore: number, totalQuestions: number) => {
    if (!lesson) return;
    stopAudioCleanly();
    setStage('complete');
    setCompleting(true);
    playFeedbackChime('complete');
    try {
      const res = await api.completeStudyLesson(lesson.lesson_id, finalScore, totalQuestions);
      setXpEarned(res.xp_earned);
      setUpdatedProfile(res.profile);
    } catch {
      // Graceful local fallback if network hiccups
      setXpEarned(lesson.xp_reward);
    } finally {
      setCompleting(false);
    }
  };

  const handleStartPractice = () => {
    if (!lesson) return;
    playFeedbackChime('click');
    stopAudioCleanly();
    if (lesson.questions.length === 0) {
      void finalizeLesson(0, 0);
      return;
    }
    setQuestionIndex(0);
    setSelectedOptionId(null);
    setShowHint(false);
    setScore(0);
    setStage('quiz');
  };

  const handleSelectOption = (optionId: string) => {
    if (!lesson || selectedOptionId !== null) return;
    const currentQ = lesson.questions[questionIndex];
    if (!currentQ) return;

    setSelectedOptionId(optionId);
    const isCorrect = optionId === currentQ.correct_option_id;
    if (isCorrect) {
      setScore((prev) => prev + 1);
      playFeedbackChime('success');
    } else {
      playFeedbackChime('warn');
    }
  };

  const handleNextQuestion = () => {
    if (!lesson) return;
    playFeedbackChime('click');
    stopAudioCleanly();

    const total = lesson.questions.length;
    if (questionIndex + 1 < total) {
      setQuestionIndex((prev) => prev + 1);
      setSelectedOptionId(null);
      setShowHint(false);
    } else {
      void finalizeLesson(score, total);
    }
  };

  if (loading) {
    return (
      <AppShell
        title="Study Lesson"
        subtitle="Interactive Critical-Thinking Practice"
      >
        <div className="py-16">
          <LoadingSpinner label="Preparing your interactive study lesson..." />
        </div>
      </AppShell>
    );
  }

  if (error || !lesson) {
    return (
      <AppShell
        title="Lesson Unavailable"
        subtitle="Interactive Critical-Thinking Practice"
      >
        <TactileCard accent="crimson" className="mx-auto max-w-lg p-6 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-100 text-rose-600">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <h2 className="text-lg font-extrabold text-slate-900">Unable to Open Lesson</h2>
          <p className="text-sm text-slate-600">{error || 'Lesson not found.'}</p>
          <div className="flex justify-center gap-3">
            <TactileButton variant="secondary" onClick={() => navigate('/study')}>
              Back to Study Academy
            </TactileButton>
          </div>
        </TactileCard>
      </AppShell>
    );
  }

  const totalQuestions = lesson.questions.length;
  const currentQuestion = stage === 'quiz' ? lesson.questions[questionIndex] : null;
  const isAnswered = selectedOptionId !== null;
  const isCurrentCorrect =
    Boolean(currentQuestion) && selectedOptionId === currentQuestion?.correct_option_id;

  const takeawayAccents: Array<'indigo' | 'teal' | 'amber'> = ['indigo', 'teal', 'amber'];

  return (
    <AppShell
      title={`Unit ${lesson.unit_number}: ${lesson.title}`}
      subtitle={lesson.subtitle}
      rightSlot={
        <div className="flex items-center gap-1.5 sm:gap-2">
          <XpPill xp={lesson.xp_reward} className="!px-2.5 !py-1 !text-[11px] sm:!text-xs" />
          <TactileButton
            variant="ghost"
            size="sm"
            onClick={() => {
              playFeedbackChime('click');
              stopAudioCleanly();
              navigate('/study');
            }}
          >
            <span className="inline-flex items-center gap-1.5">
              <ArrowLeft className="h-4 w-4" />
              <span className="hidden sm:inline">All Units</span>
            </span>
          </TactileButton>
        </div>
      }
    >
      <div className="mx-auto max-w-2xl space-y-4 sm:space-y-6 pb-4 sm:pb-6">
        {/* STAGE 1: INTRO */}
        {stage === 'intro' && (
          <div className="space-y-4 sm:space-y-6">
            <TactileCard accent="indigo" className="p-4 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-100 px-3 py-1 text-xs font-extrabold uppercase tracking-wider text-indigo-700">
                    <BookOpen className="h-3.5 w-3.5" />
                    Unit {lesson.unit_number} · {lesson.category}
                  </span>
                  <span className="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-600">
                    {lesson.duration_min} min read &amp; quiz
                  </span>
                </div>

                <TactileButton
                  variant={isSpeaking ? 'amber' : 'secondary'}
                  size="sm"
                  onClick={() => {
                    void handleToggleSpeech(lesson.story_intro);
                  }}
                >
                  <span className="inline-flex items-center gap-1.5">
                    {isSpeaking ? (
                      <>
                        <Square className="h-3.5 w-3.5 fill-current" />
                        Stop
                      </>
                    ) : (
                      <>
                        <Volume2 className="h-4 w-4 text-indigo-600" />
                        Listen
                      </>
                    )}
                  </span>
                </TactileButton>
              </div>

              <div className="space-y-2">
                <h2 className="text-xl sm:text-2xl font-black text-slate-900">
                  Quick Story: Why This Matters
                </h2>
                <div className="rounded-2xl border-2 border-indigo-100 bg-indigo-50/50 p-4 sm:p-5 text-sm sm:text-base leading-relaxed text-slate-800 whitespace-pre-line">
                  {lesson.story_intro}
                </div>
              </div>
            </TactileCard>

            {/* 3 Crisp Key Takeaways Cards */}
            <div className="space-y-3">
              <div className="flex items-center gap-2 px-1">
                <Sparkles className="h-4 w-4 text-indigo-600" />
                <h3 className="text-sm font-extrabold uppercase tracking-wider text-slate-700">
                  {lesson.key_takeaways.length} Key Takeaways to Remember
                </h3>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:gap-3">
                {lesson.key_takeaways.map((takeaway, idx) => (
                  <TactileCard
                    key={idx}
                    accent={takeawayAccents[idx % takeawayAccents.length]}
                    className="p-3.5 sm:p-5"
                  >
                    <div className="flex items-start gap-3">
                      <span className="flex h-7 w-7 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-xl bg-slate-900 font-mono text-xs sm:text-sm font-black text-white">
                        {idx + 1}
                      </span>
                      <p className="pt-0.5 text-sm sm:text-base font-semibold leading-relaxed text-slate-800">
                        {takeaway}
                      </p>
                    </div>
                  </TactileCard>
                ))}
              </div>
            </div>

            {/* Start Practice CTA */}
            <div className="pt-2">
              <TactileButton
                variant="primary"
                size="lg"
                fullWidth
                onClick={handleStartPractice}
              >
                <span className="inline-flex items-center justify-center gap-2 text-base">
                  Start Practice ({totalQuestions} Questions)
                  <ArrowRight className="h-5 w-5" />
                </span>
              </TactileButton>
            </div>
          </div>
        )}

        {/* STAGE 2: QUIZ */}
        {stage === 'quiz' && currentQuestion && (
          <div className="space-y-5">
            {/* Progress Header */}
            <TactileCard className="p-4 space-y-2">
              <div className="flex items-center justify-between text-xs font-extrabold text-slate-600">
                <span>
                  Question {questionIndex + 1} of {totalQuestions}
                </span>
                <span className="text-emerald-700">Score: {score}</span>
              </div>
              <ProgressBar
                value={questionIndex + (isAnswered ? 1 : 0)}
                max={Math.max(totalQuestions, 1)}
                color="emerald"
              />
            </TactileCard>

            {/* Question Card */}
            <TactileCard accent="indigo" className="p-4 sm:p-6 space-y-4 sm:space-y-5">
              <div className="flex items-start justify-between gap-3">
                <h2 className="text-lg sm:text-xl font-extrabold leading-snug text-slate-900">
                  {currentQuestion.prompt}
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    void handleToggleSpeech(currentQuestion.prompt);
                  }}
                  title="Read question aloud"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border-2 border-slate-200 bg-slate-50 text-indigo-600 hover:bg-indigo-50 transition"
                >
                  {isSpeaking ? (
                    <Square className="h-4 w-4 fill-current text-amber-600" />
                  ) : (
                    <Volume2 className="h-4 w-4" />
                  )}
                </button>
              </div>

              {/* Optional Side-by-Side Snippet Comparison */}
              {(currentQuestion.snippet_a || currentQuestion.snippet_b) && (
                <div
                  className={`grid grid-cols-1 gap-3 ${
                    currentQuestion.snippet_a && currentQuestion.snippet_b
                      ? 'sm:grid-cols-2'
                      : ''
                  }`}
                >
                  {currentQuestion.snippet_a && (
                    <div className="rounded-2xl border-2 border-indigo-200 bg-indigo-50/50 p-3.5 space-y-1.5">
                      <span className="inline-block rounded-md bg-indigo-600 px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-white">
                        Clue / Snippet A
                      </span>
                      <p className="font-mono text-xs sm:text-sm leading-relaxed text-slate-800">
                        “{currentQuestion.snippet_a}”
                      </p>
                    </div>
                  )}

                  {currentQuestion.snippet_b && (
                    <div className="rounded-2xl border-2 border-amber-200 bg-amber-50/50 p-3.5 space-y-1.5">
                      <span className="inline-block rounded-md bg-amber-600 px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-white">
                        Clue / Snippet B
                      </span>
                      <p className="font-mono text-xs sm:text-sm leading-relaxed text-slate-800">
                        “{currentQuestion.snippet_b}”
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Collapsible Need a Hint? */}
              {currentQuestion.hint && (
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => {
                      playFeedbackChime('click');
                      setShowHint((prev) => !prev);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-extrabold text-amber-800 hover:bg-amber-100 transition"
                  >
                    <Lightbulb className="h-3.5 w-3.5 text-amber-600" />
                    {showHint ? 'Hide Hint' : 'Need a Hint?'}
                  </button>

                  {showHint && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs sm:text-sm font-medium text-amber-900">
                      💡 {currentQuestion.hint}
                    </div>
                  )}
                </div>
              )}

              {/* Chunky Tactile Option Buttons */}
              <div className="space-y-3 pt-1">
                {currentQuestion.options.map((opt, idx) => {
                  const letter = String.fromCharCode(65 + idx);
                  const isSelected = selectedOptionId === opt.option_id;
                  const isRightAnswer = opt.option_id === currentQuestion.correct_option_id;

                  let optionStyle =
                    'border-slate-200 border-b-slate-300 bg-white text-slate-800 hover:border-indigo-300 hover:bg-indigo-50/40 active:border-b-2 active:translate-y-0.5';
                  let badgeStyle = 'bg-slate-100 text-slate-700 border-slate-200';

                  if (isAnswered) {
                    if (isRightAnswer) {
                      optionStyle =
                        'border-emerald-500 border-b-emerald-700 bg-emerald-50 text-emerald-950';
                      badgeStyle = 'bg-emerald-600 text-white border-emerald-700';
                    } else if (isSelected) {
                      optionStyle =
                        'border-amber-500 border-b-amber-700 bg-amber-50 text-amber-950';
                      badgeStyle = 'bg-amber-600 text-white border-amber-700';
                    } else {
                      optionStyle =
                        'border-slate-200 border-b-slate-200 bg-slate-50 text-slate-400 opacity-75';
                      badgeStyle = 'bg-slate-100 text-slate-400 border-slate-200';
                    }
                  }

                  return (
                    <button
                      key={opt.option_id}
                      type="button"
                      disabled={isAnswered}
                      onClick={() => handleSelectOption(opt.option_id)}
                      className={`flex w-full items-center gap-3 rounded-2xl border-2 border-b-4 p-3.5 sm:p-4 text-left transition-all ${optionStyle}`}
                    >
                      <span
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border font-mono text-xs font-black ${badgeStyle}`}
                      >
                        {letter}
                      </span>
                      <span className="flex-1 text-sm sm:text-base font-bold leading-snug">
                        {opt.label}
                      </span>
                      {isAnswered && isRightAnswer && (
                        <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
                      )}
                    </button>
                  );
                })}
              </div>
            </TactileCard>

            {/* Slide-up Emerald / Amber Feedback Drawer */}
            {isAnswered && (
              <div
                role="status"
                className={`rounded-2xl border-2 border-b-4 p-5 shadow-md transition-all space-y-4 ${
                  isCurrentCorrect
                    ? 'border-emerald-400 border-b-emerald-600 bg-emerald-50 text-emerald-950'
                    : 'border-amber-400 border-b-amber-600 bg-amber-50 text-amber-950'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl text-white ${
                      isCurrentCorrect ? 'bg-emerald-600' : 'bg-amber-600'
                    }`}
                  >
                    {isCurrentCorrect ? (
                      <CheckCircle2 className="h-6 w-6" />
                    ) : (
                      <AlertTriangle className="h-6 w-6" />
                    )}
                  </div>

                  <div className="space-y-1">
                    <h3 className="text-base font-black">
                      {isCurrentCorrect
                        ? 'Spot On! Sharp Detective Eye!'
                        : 'Good Try — Look at What the Clues Show:'}
                    </h3>
                    <p className="text-sm leading-relaxed opacity-95">
                      {currentQuestion.explanation}
                    </p>
                  </div>
                </div>

                <div className="flex justify-end">
                  <TactileButton
                    variant={isCurrentCorrect ? 'emerald' : 'amber'}
                    size="md"
                    onClick={handleNextQuestion}
                  >
                    <span className="inline-flex items-center gap-2">
                      {questionIndex + 1 < totalQuestions ? 'Next Question' : 'Next Question · Finish'}
                      <ArrowRight className="h-4 w-4" />
                    </span>
                  </TactileButton>
                </div>
              </div>
            )}
          </div>
        )}

        {/* STAGE 3: COMPLETE */}
        {stage === 'complete' && (
          <TactileCard accent="emerald" className="p-5 sm:p-8 text-center space-y-5 sm:space-y-6">
            <div className="mx-auto flex h-16 w-16 sm:h-20 sm:w-20 items-center justify-center rounded-3xl border-b-4 border-emerald-800 bg-emerald-600 text-white shadow-md">
              <Award className="h-8 w-8 sm:h-10 sm:w-10" />
            </div>

            <div className="space-y-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-extrabold uppercase tracking-wider text-emerald-800">
                Unit {lesson.unit_number} Complete!
              </span>
              <h2 className="text-2xl sm:text-3xl font-black text-slate-900">
                {score === totalQuestions && totalQuestions > 0
                  ? 'Perfect Score! You Nailed Every Clue!'
                  : 'Awesome Work Completing This Unit!'}
              </h2>
              <p className="mx-auto max-w-md text-sm leading-relaxed text-slate-600">
                You completed <strong>{lesson.title}</strong> and sharpened your ability to compare
                sources accurately and fairly.
              </p>
            </div>

            {/* Celebratory Score & +XP Summary */}
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              <div className="rounded-2xl border-2 border-slate-200 bg-slate-50 p-4">
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                  Final Score
                </div>
                <div className="mt-1 text-2xl font-black text-slate-900">
                  {score} / {totalQuestions}
                </div>
              </div>

              <div className="rounded-2xl border-2 border-emerald-200 bg-emerald-50 p-4">
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-700">
                  Accuracy
                </div>
                <div className="mt-1 text-2xl font-black text-emerald-700">
                  {totalQuestions > 0 ? Math.round((score / totalQuestions) * 100) : 100}%
                </div>
              </div>

              <div className="col-span-2 sm:col-span-1 rounded-2xl border-2 border-amber-200 bg-amber-50 p-4">
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-amber-800">
                  Reward Unlocked
                </div>
                <div className="mt-1 text-2xl font-black text-amber-700">
                  {completing
                    ? '...'
                    : `+${xpEarned !== null ? xpEarned : lesson.xp_reward} XP Earned`}
                </div>
              </div>
            </div>

            {updatedProfile && (
              <div className="flex flex-wrap items-center justify-center gap-3">
                <XpPill xp={updatedProfile.xp} />
                <StreakPill streak={updatedProfile.streak_count} />
                <span className="rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-extrabold text-indigo-700">
                  Rank: {updatedProfile.rank_title} (Lv. {updatedProfile.level})
                </span>
              </div>
            )}

            {/* Navigation Actions */}
            <div className="flex flex-col gap-2.5 sm:gap-3 pt-1 sm:flex-row sm:justify-center">
              <TactileButton
                variant="emerald"
                size="md"
                className="w-full sm:w-auto"
                onClick={() => {
                  playFeedbackChime('click');
                  navigate('/study');
                }}
              >
                <span className="inline-flex items-center justify-center gap-2">
                  Back to Study Academy
                  <ArrowRight className="h-4 w-4" />
                </span>
              </TactileButton>

              <TactileButton
                variant="primary"
                size="md"
                className="w-full sm:w-auto"
                onClick={() => {
                  playFeedbackChime('click');
                  navigate('/upload');
                }}
              >
                <span className="inline-flex items-center justify-center gap-2">
                  <Upload className="h-4 w-4" />
                  Test on Real Documents
                </span>
              </TactileButton>

              <TactileButton
                variant="ghost"
                size="md"
                className="w-full sm:w-auto"
                onClick={handleStartPractice}
              >
                <span className="inline-flex items-center justify-center gap-1.5">
                  <RotateCcw className="h-4 w-4" />
                  Practice Again
                </span>
              </TactileButton>
            </div>
          </TactileCard>
        )}
      </div>
    </AppShell>
  );
}
