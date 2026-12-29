/** MISSION, Mission resolution: the worker thread that `mission-fights.ts` hands each fight to. */
import { foughtMission } from './fight-mission.ts';
import { serveJobs } from './side-by-side.ts';

serveJobs(foughtMission);
