// Tags EVERY open job that hasn't been tagged yet (ai-tags.ts), not just the newest 100 that
// each import tags, and reads older jobs again when tagging asks something new (AI_TAGS_VERSION:
// years of experience and must-have skills were added 2026-11-28). For catching up.
//
// run it by hand:   cd backend  &&  npm run tag-jobs
// It tags AI_JOBS_PER_RUN new jobs and reads AI_RETAG_PER_RUN older ones at a time (set them to
// 1000 to go faster), and keeps going until everything is done or the AI service says no (usually
// its free daily limit: then run it again tomorrow, and it picks up where it stopped).
import { retagPerRun, tagNewJobs } from './ai-tags.js';

let total = 0;
for (;;) {
  const tagged = await tagNewJobs(retagPerRun());
  total += tagged;
  if (tagged === 0) break;
  // the free tiers allow about 15 requests a minute, so wait a little before the next group
  await new Promise((done) => setTimeout(done, 5000));
}
console.log(`tag-jobs: tagged ${total} jobs in all`);
