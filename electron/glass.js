// Poori screen ka sheesha: border, aur Sara ka pointer.
const border = document.getElementById("border");
const note = document.getElementById("note");
let hide;
let fade;
let working = false;

panel.on((state) => {
  if (state.border) {
    border.classList.add("on");
    fade = setTimeout(() => (note.style.opacity = 0), 5000);
  }
  if ("working" in state && state.working !== working) {
    working = state.working;
    clearTimeout(fade);
    border.classList.toggle("work", working);
    note.textContent = working ? "Sara is working. Press Esc to stop." : "Sara can see this screen";
    note.style.opacity = 1;
    if (!working) fade = setTimeout(() => (note.style.opacity = 0), 4000);
  }
  if (state.look) sarhaPointer.look(state.look.style, state.look.size);
  if (state.click) sarhaPointer.click();
  if (!("arrow" in state)) return;
  clearTimeout(hide);
  if (!state.arrow) return sarhaPointer.hide();
  sarhaPointer.move(state.arrow.x, state.arrow.y, state.arrow.text);
  if (!state.keep) {
    sarhaPointer.click();
    hide = setTimeout(sarhaPointer.hide, 20_000);
  }
});
