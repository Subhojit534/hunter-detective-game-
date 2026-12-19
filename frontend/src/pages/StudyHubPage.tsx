import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  Clock,
  GraduationCap,
  Layers,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Star,
  Upload,
} from 'lucide-react';
import type { StudyLessonSummary } from '../types';
import { api } from '../lib/api';
import { playFeedbackChime } from '../lib/audio';
import { AppShell } from '../components/AppShell';
import {
  LoadingSpinner,
  ProgressBar,
  TactileButton,
  TactileCard,
  XpPill,
} from '../components/ui';

type CardAccent = 'indigo' | 'amber' | 'violet' | 'teal' | 'emerald';

function getUnitTheme(unitNumber: number): {
  accent: CardAccent;
  medallionClass: string;
  categoryClass: string;
  Icon: typeof BookOpen;
} {
  switch ((unitNumber - 1) % 5) {
    case 0:
      return {
        accent: 'indigo',
        medallionClass: 'bg-indigo-600 border-indigo-800 text-white',
        categoryClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
        Icon: BookOpen,
      };
    case 1:
      return {
        accent: 'amber',
        medallionClass: 'bg-amber-500 border-amber-700 text-white',
        categoryClass: 'bg-amber-50 text-amber-800 border-amber-200',
        Icon: Clock,
      };
    case 2:
      return {
        accent: 'violet',
        medallionClass: 'bg-violet-600 border-violet-800 text-white',
        categoryClass: 'bg-violet-50 text-violet-700 border-violet-200',
        Icon: Layers,
      };
    case 3:
      return {
        accent: 'teal',
        medallionClass: 'bg-teal-600 border-teal-800 text-white',
        categoryClass: 'bg-teal-50 text-teal-700 border-teal-200',
        Icon: Sparkles,
      };
    case 4:
    default:
      return {
        accent: 'emerald',
        medallionClass: 'bg-emerald-600 border-emerald-800 text-white',
        categoryClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
        Icon: ShieldCheck,
      };
  }
}

export default function StudyHubPage() {
  const navigate = useNavigate();

  const [lessons, setLessons] = useState<StudyLessonSummary[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const loadLessons = async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await api.listStudyLessons();
      const sorted = [...list].sort((a, b) => a.unit_number - b.unit_number);
      setLessons(sorted);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Study Academy units.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadLessons();
  }, []);

  const completedCount = useMemo(
    () => lessons.filter((l) => l.completed).length,
    [lessons]
  );

  const earnedXp = useMemo(
    () => lessons.reduce((sum, l) => (l.completed ? sum + l.xp_reward : sum), 0),
    [lessons]
  );

  const totalPossibleXp = useMemo(
    () => lessons.reduce((sum, l) => sum + l.xp_reward, 0),
    [lessons]
  );

  const nextLesson = useMemo(
    () => lessons.find((l) => !l.completed) ?? lessons[0] ?? null,
    [lessons]
  );

  if (loading) {
    return (
      <AppShell
        title="Study Academy"
        subtitle="Learn how to spot clues, read logs, and think critically — no experience needed"
      >
        <div className="py-16">
          <LoadingSpinner label="Opening Study Academy learning path..." />
        </div>
      </AppShell>
    );
  }

  if (error) {
    return (
      <AppShell
        title="Study Academy"
        subtitle="Learn how to spot clues, read logs, and think critically — no experience needed"
      >
        <TactileCard accent="crimson" className="mx-auto max-w-lg p-6 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-100 text-rose-600">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <h2 className="text-lg font-extrabold text-slate-900">Could Not Load Study Units</h2>
          <p className="text-sm text-slate-600">{error}</p>
          <div className="flex justify-center">
            <TactileButton
              variant="primary"
              onClick={() => {
                void loadLessons();
              }}
            >
              Try Again
            </TactileButton>
          </div>
        </TactileCard>
      </AppShell>
    );
  }

  const allCompleted = lessons.length > 0 && completedCount === lessons.length;

  return (
    <AppShell
      title="Study Academy"
      subtitle="Learn how to spot clues, read logs, and think critically — no experience needed"
      rightSlot={
        <div className="flex items-center gap-1.5 sm:gap-2">
          <XpPill xp={earnedXp} className="!px-2.5 !py-1 !text-[11px] sm:!text-xs" />
          <TactileButton
            variant="secondary"
            size="sm"
            onClick={() => {
              playFeedbackChime('click');
              navigate('/upload');
            }}
          >
            <span className="inline-flex items-center gap-1.5">
              <Upload className="h-4 w-4 text-indigo-600" />
              <span className="hidden sm:inline">Practice on Files</span>
            </span>
          </TactileButton>
        </div>
      }
    >
      <div className="mx-auto max-w-3xl lg:max-w-4xl space-y-5 sm:space-y-7">
        {/* Friendly Student Intro & Overall Mastery Card */}
        <TactileCard accent={allCompleted ? 'emerald' : 'indigo'} className="p-4 sm:p-6 space-y-4 sm:space-y-5">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div className="flex items-start gap-3 sm:gap-4">
              <div
                className={`flex h-12 w-12 sm:h-14 sm:w-14 shrink-0 items-center justify-center rounded-2xl border-b-4 text-white ${
                  allCompleted
                    ? 'border-emerald-800 bg-emerald-600'
                    : 'border-indigo-800 bg-indigo-600'
                }`}
              >
                {allCompleted ? (
                  <Award className="h-6 w-6 sm:h-7 sm:w-7" />
                ) : (
                  <GraduationCap className="h-6 w-6 sm:h-7 sm:w-7" />
                )}
              </div>

              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-indigo-700">
                    5-Unit Beginner Path
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                    {earnedXp} / {totalPossibleXp} XP
                  </span>
                </div>
                <h2 className="text-lg sm:text-2xl font-black leading-snug text-slate-900">
                  {allCompleted
                    ? 'Academy Graduate! All 5 Units Mastered!'
                    : 'Build Fact-Checking Superpowers — One Unit at a Time'}
                </h2>
                <p className="text-xs sm:text-sm leading-relaxed text-slate-600">
                  Short 3-minute mini-stories that teach you to compare records, catch time &amp;
                  number mix-ups, and stay fair without jumping to conclusions.
                </p>
              </div>
            </div>

            {nextLesson && (
              <div className="shrink-0 w-full md:w-auto">
                <TactileButton
                  variant={allCompleted ? 'emerald' : 'primary'}
                  size="md"
                  className="w-full md:w-auto"
                  onClick={() => {
                    playFeedbackChime('click');
                    navigate(`/study/${nextLesson.lesson_id}`);
                  }}
                >
                  <span className="inline-flex items-center justify-center gap-2">
                    {allCompleted
                      ? `Review Unit ${nextLesson.unit_number}`
                      : `Continue Unit ${nextLesson.unit_number}`}
                    <ArrowRight className="h-4 w-4" />
                  </span>
                </TactileButton>
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-3 sm:p-4 space-y-2">
            <div className="flex items-center justify-between text-xs font-extrabold text-slate-700">
              <span>Overall Academy Mastery</span>
              <span>
                {completedCount} / {lessons.length} Units
              </span>
            </div>
            <ProgressBar
              value={completedCount}
              max={Math.max(lessons.length, 1)}
              color="emerald"
              showPercent
            />
          </div>
        </TactileCard>

        {/* Duolingo-Style Winding 5-Unit Learning Path */}
        <div className="relative space-y-3.5 sm:space-y-5">
          {/* Subtle vertical connecting spine on desktop */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-10 left-8 top-10 hidden w-1 rounded-full bg-slate-200 md:left-1/2 md:-translate-x-1/2 md:block"
          />

          {lessons.map((lesson, index) => {
            const theme = getUnitTheme(lesson.unit_number);
            const UnitIcon = theme.Icon;
            const isNextUp = !lesson.completed && nextLesson?.lesson_id === lesson.lesson_id;

            // Gentle Duolingo winding offset on md+ screens
            const windingOffsetClass =
              index % 2 === 0 ? 'md:mr-16 lg:mr-24' : 'md:ml-16 lg:ml-24';

            return (
              <div key={lesson.lesson_id} className={`relative ${windingOffsetClass}`}>
                <TactileCard
                  accent={lesson.completed ? 'emerald' : theme.accent}
                  className={`p-4 sm:p-5 transition-transform ${
                    isNextUp ? 'ring-2 ring-indigo-500 ring-offset-2' : ''
                  }`}
                >
                  <div className="flex flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-between">
                    {/* Left: Unit Medallion + Info */}
                    <div className="flex items-start gap-3 sm:gap-4 min-w-0">
                      <div className="relative shrink-0">
                        <div
                          className={`flex h-14 w-14 sm:h-16 sm:w-16 flex-col items-center justify-center rounded-2xl border-b-4 shadow-sm ${
                            lesson.completed
                              ? 'border-emerald-800 bg-emerald-600 text-white'
                              : theme.medallionClass
                          }`}
                        >
                          <UnitIcon className="h-5 w-5 sm:h-6 sm:w-6" />
                          <span className="mt-0.5 text-[10px] font-black uppercase tracking-wider">
                            Unit {lesson.unit_number}
                          </span>
                        </div>
                        {lesson.completed && (
                          <span className="absolute -right-1.5 -top-1.5 flex h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-emerald-500 text-white shadow">
                            <CheckCircle2 className="h-4 w-4" />
                          </span>
                        )}
                      </div>

                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] sm:text-[11px] font-extrabold uppercase tracking-wider ${theme.categoryClass}`}
                          >
                            {lesson.category}
                          </span>

                          <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600">
                            <Clock className="h-3 w-3" />
                            {lesson.duration_min}m
                          </span>

                          <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-extrabold text-amber-800">
                            +{lesson.xp_reward} XP
                          </span>

                          {isNextUp && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-white">
                              Up Next
                            </span>
                          )}
                        </div>

                        <h3 className="text-base sm:text-lg font-extrabold leading-snug text-slate-900">
                          {lesson.title}
                        </h3>
                        <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">{lesson.subtitle}</p>

                        {lesson.completed && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-extrabold text-emerald-700">
                              <CheckCircle2 className="h-3 w-3" />
                              Completed
                            </span>
                            <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-extrabold text-amber-800">
                              <Star className="h-3 w-3 fill-amber-400 text-amber-500" />
                              Best: {lesson.best_score}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Right: Start Lesson / Review CTA */}
                    <div className="flex w-full sm:w-auto sm:flex-col items-end justify-end shrink-0">
                      <TactileButton
                        variant={
                          lesson.completed
                            ? 'emerald'
                            : isNextUp
                            ? 'primary'
                            : 'secondary'
                        }
                        size="md"
                        className="w-full sm:w-auto"
                        onClick={() => {
                          playFeedbackChime('click');
                          navigate(`/study/${lesson.lesson_id}`);
                        }}
                      >
                        <span className="inline-flex items-center justify-center gap-2">
                          {lesson.completed ? (
                            <>
                              <RotateCcw className="h-4 w-4" />
                              Review
                            </>
                          ) : (
                            <>
                              Start Lesson
                              <ArrowRight className="h-4 w-4" />
                            </>
                          )}
                        </span>
                      </TactileButton>
                    </div>
                  </div>
                </TactileCard>
              </div>
            );
          })}
        </div>
      </div>
    </AppShell>
  );
}
