import "@fontsource/newsreader/400.css";
import "@fontsource/newsreader/600.css";
import "@fontsource/ibm-plex-mono/400.css";
import "./styles.css";
import { initMotion } from "./motion";

initMotion();

const play = document.getElementById("play");
const state = document.getElementById("state");
play?.addEventListener("click", () => {
  if (state) state.textContent = "playing";
});
