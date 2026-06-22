/**
 * Salesperson project-match regression tests (L-590794 Miracle / Nayan vs Marina / Pooja).
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const root = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const pm = require("./project-match.js");

const SSP_PROJECTS = [
  {
    name: "singapore-miracle",
    display_name: "Singapore Miracle",
    salesperson_name: "Nayan Vagrecha",
    salesperson_phone: "917471185956",
    is_primary: false,
  },
  {
    name: "singapore-marina",
    display_name: "Singapore Marina",
    salesperson_name: "Pooja Joshi",
    salesperson_phone: "917471170193",
    is_primary: true,
  },
];

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

// Meta form junk "yes" must not resolve to Marina (is_primary)
{
  const lead = {
    primary_project_name: "yes",
    property_interest: "yes",
    message: "Meta Lead Form submission. Name: Test. Interested in yes",
  };
  const matched = pm.matchProject(SSP_PROJECTS, lead);
  assert(!matched || matched.name !== "singapore-marina", "junk yes should not pick Marina is_primary");
}

// Unknown meta_lead_form (no project) must not default to Marina
{
  const matched = pm.matchProject(SSP_PROJECTS, {
    primary_source: "meta_lead_form",
    source: "meta_lead_form",
    primary_project_name: "",
    property_interest: "",
    message: "Meta Lead Form submission. Name: Test User.",
  });
  assert(!matched || matched.name !== "singapore-marina", "unknown meta form must not pick Marina is_primary");
}

// Navlakha + shops in thread → Miracle / Nayan
{
  const lead = {
    primary_project_name: "yes",
    property_interest: "yes",
    message: "Pricing",
    thread_hay:
      "Are you looking to buy a property near Navlakha?: Yes What kind of property are you looking for?: Shops Singapore Miracle small shops Navlakha",
  };
  const matched = pm.matchProject(SSP_PROJECTS, lead);
  assert(matched?.name === "singapore-miracle", "Navlakha shops → Miracle");
  assert(matched?.salesperson_name === "Nayan Vagrecha", "Miracle → Nayan");
}

// Reply guard: Claude wrote Miracle but lead has Pooja
{
  const lead = {
    primary_salesperson_name: "Pooja Joshi",
    primary_salesperson_phone: "917471170193",
    primary_project_name: "yes",
  };
  const text =
    "Perfect! Tomorrow morning, Singapore Miracle site par. Pooja ka number: +91 74711 70193.";
  const thread =
    "Customer: Are you looking to buy a property near Navlakha?: Yes\nVaani: Singapore Miracle mein small shops hain";
  const aligned = pm.alignLeadSalespersonWithThread(lead, text, thread);
  assert(aligned.primary_salesperson_name === "Nayan Vagrecha", "align → Nayan");
  assert(String(aligned.primary_salesperson_phone).endsWith("85956"), "align → Nayan phone");
  const fixed = pm.swapWrongSalespersonPhonesInText(text, aligned);
  assert(fixed.includes("74711 85956"), "swap Pooja phone → Nayan in text");
  assert(!fixed.includes("70193"), "Pooja phone removed from text");
}

// Meta field inference
{
  const fd = [
    { name: "interested_in", values: ["yes"] },
    { name: "Are you looking to buy a property near Navlakha?", values: ["Yes"] },
    { name: "What kind of property are you looking for?", values: ["Shops"] },
  ];
  assert(pm.inferProjectFromMetaFieldData(fd) === "Singapore Miracle", "meta fields → Miracle");
}

// Riyasat thread → Anil Sindhiya
{
  const lead = {
    primary_project_name: "Brokers Form",
    message: "Grand Riyasat brochure chahiye",
    thread_hay: "Customer: Riyasat plots ke baare mein batao",
  };
  const aligned = pm.alignLeadSalespersonWithThread(lead, "The Grand Riyasat Super Corridor plots", lead.thread_hay);
  assert(aligned.primary_salesperson_name === "Anil Sindhiya", "Riyasat → Anil");
  assert(String(aligned.primary_salesperson_phone).endsWith("12663"), "Riyasat → Anil phone");
}

// Maharaja → Kamal Rathore
{
  const lead = {
    primary_project_name: "yes",
    message: "King Estate Maharaja rate?",
  };
  const aligned = pm.alignLeadSalespersonWithThread(lead, "King Estate Maharaja plots Super Corridor", "");
  assert(aligned.primary_salesperson_name === "Kamal Rathore", "Maharaja → Kamal");
  assert(String(aligned.primary_salesperson_phone).endsWith("06617"), "Maharaja → Kamal phone");
}

// CTWA resolver ignores garbage hint
{
  const ctwaSrc = readFileSync(join(root, "ctwa_project_resolve.js"), "utf8");
  const fn = ctwaSrc.match(/function resolveCtwaProjectDisplay[\s\S]+\n\}/)?.[0];
  assert(fn, "ctwa resolver missing");
  const run = (lead) => {
    const script = `${fn}\nresolveCtwaProjectDisplay(${JSON.stringify(lead)});\n`;
    return Function(script + "return resolveCtwaProjectDisplay(arguments[0]);")(lead);
  };
  assert(run({ primary_project_name: "yes", message: "hi" }) === "", "garbage yes alone → empty");
  assert(
    run({
      message: "Are you looking to buy a property near Navlakha?: Yes. Shops",
    }) === "Singapore Miracle",
    "navlakha shops message → Miracle",
  );
}

console.log("OK salesperson project match (7 cases)");
