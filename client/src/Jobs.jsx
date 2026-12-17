import { Code2, Globe, GraduationCap, Mail, MousePointer2, Search } from "lucide-react";
import Sites from "./Sites.jsx";

const KIND = {
  research: [Search, "Researching"],
  browse: [Globe, "Browsing"],
  use_computer: [MousePointer2, "Working on your PC"],
  write_code: [Code2, "Writing code"],
  reply_mail: [Mail, "Replying to a mail"],
  do_skill: [MousePointer2, "Doing your task"],
  stop_learning: [GraduationCap, "Learning your task"],
  fix_skill: [GraduationCap, "Updating what I learned"],
  make_project: [Code2, "Building your project"],
  change_project: [Code2, "Updating your project"],
  run_project: [Code2, "Starting your project"],
};

/** Sara abhi kya-kya kar rahi hai; kai kaam ek saath bhi. */
export default function Jobs({ jobs }) {
  return jobs.map((j) => {
    const [Icon, label] = KIND[j.kind] ?? [Search, "Working"];
    return (
      <section className="job" key={j.id} aria-label={label}>
        <h3>
          <Icon size={17} aria-hidden="true" /> {label}
        </h3>
        <p>{j.title}</p>
        {j.now && (
          <p className="now" role="status">
            {j.now}
          </p>
        )}
        <Sites sites={j.sites ?? []} live />
      </section>
    );
  });
}

/** Server ki khabar se list badlo. */
export function nextJobs(jobs, { id, over, kind, title, now, sites }) {
  const rest = jobs.filter((j) => j.id !== id);
  if (over) return rest;
  const old = jobs.find((j) => j.id === id);
  const next = { id, kind, title, now: now || old?.now, sites: sites ?? old?.sites, at: Date.now() };
  return old ? jobs.map((j) => (j.id === id ? next : j)) : [...rest, next];
}
