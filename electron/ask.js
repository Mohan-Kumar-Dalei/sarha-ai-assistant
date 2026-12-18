const yes = document.getElementById("yes");
const no = document.getElementById("no");
panel.on(({ what, title, yes: save, no: leave }) => {
  document.getElementById("what").textContent = what;
  if (title) document.getElementById("title").textContent = title;
  if (title) document.getElementById("what").classList.add("long"); // Save ka card: kai line
  if (save) yes.textContent = save;
  if (leave) no.textContent = leave;
  setTimeout(() => (yes.disabled = false), 600); // galti se, aate hi na dab jaaye
});
yes.onclick = () => panel.answer(true);
no.onclick = () => panel.answer(false);
