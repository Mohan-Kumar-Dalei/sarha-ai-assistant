const $ = (id) => document.getElementById(id);
const address = $("address");

for (const name of ["back", "forward", "reload", "outside"]) $(name).onclick = () => window.browser.do(name);

document.querySelector("form").onsubmit = (e) => {
  e.preventDefault();
  window.browser.do("go", address.value);
  address.blur();
};
address.onfocus = () => address.select();

window.browser.onState(({ url, back, forward, loading, problem }) => {
  $("back").disabled = !back;
  $("forward").disabled = !forward;
  $("reload").classList.toggle("loading", loading);
  address.classList.toggle("problem", Boolean(problem));
  if (document.activeElement !== address) address.value = problem || url;
});
window.browser.onFocus(() => address.focus());
