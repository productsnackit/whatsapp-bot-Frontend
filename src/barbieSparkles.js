/* Mihika's pink dashboard: sparkles, hearts and butterflies follow the mouse (started from App.jsx
   with the pink theme), each lasting about 3 seconds. Mouse only, never blocks clicks, off when the device asks for less motion. */
const SHAPES = ["✨", "🦋", "💖", "✨", "🌸", "✨", "💕"];

export function startSparkles() {
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return () => {};
  let last = 0;
  const onMove = (event) => {
    if (event.pointerType && event.pointerType !== "mouse") return;
    const now = performance.now();
    if (now - last < 45) return; // a few a second, not one per pixel
    last = now;
    const spark = document.createElement("span");
    spark.className = "barbie-spark";
    spark.textContent = SHAPES[Math.floor(Math.random() * SHAPES.length)];
    spark.style.left = `${event.clientX}px`;
    spark.style.top = `${event.clientY}px`;
    spark.style.setProperty("--dx", `${Math.round(Math.random() * 80 - 40)}px`);
    spark.style.setProperty("--dy", `${Math.round(-40 - Math.random() * 70)}px`);
    spark.style.fontSize = `${10 + Math.round(Math.random() * 10)}px`;
    document.body.appendChild(spark);
    setTimeout(() => spark.remove(), 3000);
  };
  window.addEventListener("pointermove", onMove, { passive: true });
  return () => {
    window.removeEventListener("pointermove", onMove);
    document.querySelectorAll(".barbie-spark").forEach((spark) => spark.remove());
  };
}
