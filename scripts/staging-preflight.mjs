// Pre-deployment staging host checks:
// node scripts/staging-preflight.mjs staging.example.com [--ssh] [--ssh-port <port>]
import {
  PREFLIGHT_USAGE,
  parseStagingPreflightArgs,
  runStagingPreflight,
} from "./staging-preflight-lib.mjs";

let options;
try {
  options = parseStagingPreflightArgs(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : PREFLIGHT_USAGE);
  process.exit(1);
}

if (options.help) {
  console.log(PREFLIGHT_USAGE);
  process.exit(0);
}

try {
  const result = await runStagingPreflight(options);
  for (const check of result.checks) {
    console.log(`${check.pass ? "PASS" : "FAIL"} ${check.name} :: ${check.detail}`);
    if (!check.pass && check.remediation) console.log(`  HINT ${check.remediation}`);
  }

  if (!result.pass) {
    console.error("PREFLIGHT FAILED");
    process.exit(1);
  }
  console.log("PREFLIGHT GREEN");
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
