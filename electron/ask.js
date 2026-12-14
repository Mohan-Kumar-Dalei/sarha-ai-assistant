const yes = document.getElementById("yes");
panel.on(({ what }) => {
  document.getElementById("what").textContent = what;
  setTimeout(() => (yes.disabled = false), 600); // galti se, aate hi na dab jaaye
});
yes.onclick = () => panel.answer(true);
document.getElementById("no").onclick = () => panel.answer(false);
