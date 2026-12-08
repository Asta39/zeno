/**
 * Stores the demo company's current state as the golden copy the nightly
 * reset restores from (docs/DEMO-SANDBOX.md §7). Needs DEMO_ORG_ID.
 *   npx tsx --env-file=.env.local scripts/demo/save-golden.ts --confirm
 */
export {};

async function main() {
  if (!process.argv.includes("--confirm")) {
    console.log("Dry run: nothing written. Re-run with --confirm.");
    return;
  }
  const { saveDemoGolden } = await import("../../src/lib/demo-reset");
  const r = await saveDemoGolden();
  console.log(`Golden snapshot saved to ${r.path} (${r.rows} rows).`);
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
