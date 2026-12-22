import { seasonDateline } from "@/lib/season";

/* A visitor on reduced motion reads the printed stack until the app arrives
   (index.html), so it goes by their clock, as the app does, and not by the
   build's. The press prints this straight after the stack. */
const stack = document.querySelector(".prerender")!;
stack.querySelector(".cover2__issue > :last-child")!.textContent = seasonDateline();
const year = String(new Date().getFullYear());
for (const line of stack.querySelectorAll(".back2__issue, .reader__foot a")) {
  line.lastChild!.nodeValue = year;
}
