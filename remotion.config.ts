import {Config} from '@remotion/cli/config';

// Render reliability (run #31, shard 11): with --concurrency=4 and software
// GL (swangle) on free GitHub runners, a single frame can occasionally take
// longer than Remotion's default 30s delayRender timeout ("Waiting for
// fonts to load" / frame timeout, target closed), failing the whole shard
// even though 19/20 shards render fine. Give frames 90s before timing out.
// The workflow passes no --timeout flag, so this config value applies there
// too; look and render time are unchanged for normal frames.
Config.setDelayRenderTimeoutInMilliseconds(90000);

// Default for local renders (the workflow's --concurrency flag overrides
// this on Actions): 3 tabs instead of 4 lowers memory/CPU pressure from
// parallel 1080x1920 three.js canvases under software GL.
Config.setConcurrency(3);
