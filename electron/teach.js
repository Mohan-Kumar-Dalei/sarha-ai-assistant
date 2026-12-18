const $ = (id) => document.getElementById(id);

const add = () => {
  const text = $("text").value.trim();
  if (!text) return;
  teach.note(text);
  $("text").value = "";
  $("add").disabled = true;
  $("said").textContent = `Got it: ${text}`;
};

teach.on((s) => {
  $("name").textContent = s.name || "Teaching Sara";
  $("count").textContent = `${(s.steps ?? 0) - (s.notes ?? 0)} actions, ${s.notes ?? 0} notes`;
});
$("text").oninput = () => ($("add").disabled = !$("text").value.trim());
$("text").onkeydown = (e) => {
  if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
  e.preventDefault();
  add();
};
$("add").onclick = add;

const end = (act) => {
  if (act === "stop") add(); // likha hua par joda nahi: kho na jaaye
  for (const b of document.querySelectorAll("button")) b.disabled = true;
  $("said").textContent = act === "stop" ? "Understanding what you showed me..." : "Stopping...";
  teach.end(act);
};
$("done").onclick = () => end("stop");
$("cancel").onclick = () => end("cancel");
