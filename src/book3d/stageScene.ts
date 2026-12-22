import { lateModule } from "@/lib/lateModule";

/** three.js, the scene and the mode cursors: one chunk, shared by the stage
    that mounts the book and the view that draws the cursors over it. Null
    until it has arrived. */
export const useStageScene = lateModule(() => import("./StageCanvas"));
