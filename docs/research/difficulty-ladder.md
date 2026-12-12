# Difficulty Ladder: Low Friction to Start, Real Struggle Inside

## Question

How should Lanna lower the activation cost of starting after a break (or starting a hard target video or live speaking scene) without relaxing retrieval difficulty (P3) or turning practice into cheap streaks and gimmicks (P1)?

## Outcome

Three focused changes across Today, Watch/Speak, and Lesson End:

1. **5-Day Dynamic Return / Start Ramp + Stale Carry-Over Clearing (`src/core/return-ramp.ts`, `src/core/carry-over.ts`, `components/return-ramp-card.tsx`):**
   - When a learner is starting fresh or returning after two or more missed days, Today opens with a 5-day ramp scaled to their daily goal (`rampMinutes(goalMinutes)`).
   - Goals under 15 minutes/day stay flat (`null`). Goals from 15 to 60 minutes climb smoothly from 5 minutes on Day 1; larger goals (60–600 minutes) follow an accelerating geometric curve from 5–10 minutes up to full pace.
   - Stale unfinished carry-over tasks from before the gap are cleared on return so the screen does not confront a returning learner with a wall of backlog.
   - Day 1 focuses on a retrieval-first baseline: up to 8 strongest overdue Review cards (`/review?limit=8&mode=baseline`) and 5 Listen sentences (`/listen?count=5`). Days 2–5 progressively unlock lessons, reading/media, strengthening/words, and speaking/fluency. Every primary Start button shows its concrete duration (`Start · X min`). Dismissing the ramp restores the full daily plan immediately.
2. **5-Day Target Ladder (`src/core/target-ladder.ts`, `components/target-ladder.tsx`):**
   - Videos below 93% known words (`LISTEN_FLOOR`) on Watch preview and upcoming dated Speak scenes on `/speak` get a 5-rung vertical ladder capped to the target's real length and the learner's daily goal.
   - Watch starts with up to three clips before preparation. The learner marks which clips they understood on the first listen. Step 5 repeats the check before the full video. Show both self-reports only when the clip times and text match. Familiarity with these clips limits what this says about listening elsewhere.
   - A skipped step opens the next one and stays marked as skipped. Practice can continue on the same day.
   - Speak progresses from baseline key phrases / Self-talk (Day 1), scripted walkthrough (Day 2), Speed reps (Day 3), live Speak with self-repair prompts (Day 4), to a full live scene run (Day 5).
3. **Within-Session Mastery Proof & Extreme-Only Flow-Zone Nudge (`src/core/lesson-mastery.ts`, `components/lesson/lesson-player.tsx`):**
   - Lesson End separates clean first tries, later independent recall, assisted answers and remaining misses. Today offers up to three outstanding sentences from yesterday for another typed attempt.
   - After a completed ramp step, a first-try rate below 50% offers a repeat. Otherwise learners can move ahead once that day if they finished early, exceeded 90%, or have no qualifying lesson. These thresholds and the six-item minimum are product choices. The learner’s daily goal stays unchanged.
   - Only at extremes (`< 50%` or `> 90%` first-try accuracy on lessons of at least 6 reps) does Lesson End offer a quiet adjustment: a 2-minute trigger-focused warm-up (`/lesson?unit=<id>&mode=warmup`) when too steep, or stepping up to `"strong"` (`/lesson?unit=<id>&stage=strong`) / 60s Blitz when too smooth. Normal 50%–90% sessions show no nudge.

## Mechanisms & Design Choices

- **Lowering start friction without lowering rep difficulty (P3):** Cognitive effort carries a measurable subjective cost (`westbrook2015`, `shenhav2017`, `kool2018`). After an interruption, an oversized backlog plus a 35–60 minute plan invites avoidance before retrieval begins. Scaling Day 1 to 3–5 minutes of high-confidence retrieval (strongest overdue cards first, 5 Listen sentences) makes starting cheap while keeping every single rep retrieval-first.
- **Self-efficacy from observed mastery, not empty praise (`bandura1977`):** Showing the exact sentences a learner missed on try 1 and repaired by the end of the session makes progress inside a 3-minute lesson visible without inflating scores or awarding unearned XP.
- **Flow zone at the edges (`csikszentmihalyi1990`):** Most lessons should stay untouched in the 50%–90% productive struggle band. Interventions appear only when first-try accuracy falls below 50% (offering a 6-rep warm-up) or rises above 90% (offering `strong` stage or Blitz).
- **Fresh start & habit resilience (`dai2014`, `lally2010`):** Habit studies suggest occasional missed days do not erase long-term habit formation (`lally2010`), and temporal landmarks / clean slates support re-engagement (`dai2014`). Clearing stale carry-over after a 2+ day gap gives a clean re-entry without erasing real progress.

## What not to copy

- **Never turn difficulty down inside reps (P3):** Do not replace typed retrieval with passive reading or free multiple-choice hints just to keep accuracy high.
- **Never add streak-freeze microtransactions, guilt copy, or confetti popups (P1):** Keep the return ramp and mastery proof quiet, factual, and dismissible.
- **Never cite YouTube inspiration as empirical evidence (W4):** Popular framing motivates the UX question; design claims in the app rest on primary research with explicit limits.

## Sources

### Videos (inspiration, not primary research)

- erin meryl mcgurk — *USER MANUAL 005: train your brain to crave hard things, not cheap dopamine* (<https://youtu.be/y-Eey_Ng44A>)

### Research

- Westbrook, A., & Braver, T. S. (2015). Cognitive effort: A neuroeconomic approach. *Cognitive, Affective, & Behavioral Neuroscience*, 15(2), 395–415. `doi:10.3758/s13415-015-0334-y`
- Shenhav, A., Musslick, S., Lieder, F., Kool, W., Griffiths, T. L., Cohen, J. D., & Botvinick, M. M. (2017). Toward a rational and mechanistic account of mental effort. *Annual Review of Neuroscience*, 40, 99–124. `doi:10.1146/annurev-neuro-072116-031526`
- Kool, W., & Botvinick, M. (2018). Mental labour. *Nature Human Behaviour*, 2(12), 899–908. `doi:10.1038/s41562-018-0401-9`
- Bandura, A. (1977). Self-efficacy: Toward a unifying theory of behavioral change. *Psychological Review*, 84(2), 191–215. `doi:10.1037/0033-295x.84.2.191`
- Bandura, A. (1997). *Self-efficacy: The exercise of control*. W. H. Freeman.
- Csikszentmihalyi, M. (1990). *Flow: The psychology of optimal experience*. Harper & Row.
- Lally, P., van Jaarsveld, C. H. M., Potts, H. W. W., & Wardle, J. (2010). How are habits formed: Modelling habit formation in the real world. *European Journal of Social Psychology*, 40(6), 998–1009. `doi:10.1002/ejsp.674`
- Dai, H., Milkman, K. L., & Riis, J. (2014). The fresh start effect: Temporal landmarks motivate aspirational behavior. *Management Science*, 60(10), 2563–2582. `doi:10.1287/mnsc.2014.1901`
