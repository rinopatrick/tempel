// Isolated instance prepared by scripts/verify-release.sh: node scripts/live-probe.mjs [baseUrl]
// HTTPS staging edge without the removed seed route:
// node scripts/live-probe.mjs https://host --edge --origin http://host:3000 --evidence evidence.json
import { parseLiveProbeArgs, runLiveProbe, writeProbeEvidence } from "./live-probe-lib.mjs";

const options = parseLiveProbeArgs(process.argv.slice(2));
const evidence = await runLiveProbe(options);

for (const result of evidence.checks) {
  console.log(`${result.pass ? "PASS" : "FAIL"} ${result.name} :: ${result.detail}`);
}

if (options.evidence) {
  await writeProbeEvidence(evidence, options.evidence);
  console.log(`EVIDENCE ${options.evidence}`);
}

if (!evidence.pass) process.exit(1);
console.log(options.edge ? "EDGE PROBE GREEN" : "LIVE PROBE GREEN");
