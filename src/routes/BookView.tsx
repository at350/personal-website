import { Component, Suspense, lazy, useCallback, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router";
import { BookStage } from "@/book3d/BookStage";
import { useStageScene } from "@/book3d/stageScene";
import { ExperienceDock, type ExperienceMode } from "@/components/ExperienceDock";
import { bookLocationForSpread, spreadForBookLocation } from "@/magazine/folio";

/* The fire behind the book (WebGL) loads only once Ignite is chosen. */
const IgniteFire = lazy(() =>
  import("@/ignite/IgniteFire").then((m) => ({ default: m.IgniteFire })),
);

/** The fire is only a backdrop. Each deploy renames its file, so a tab that was
    open through one can no longer fetch it. Ignite then burns without the fire
    behind it, where the error would otherwise close the whole book. */
class FireBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** The desktop's home: the book, the dock beside it, and the cursors over it. */
export function BookView({ onUnavailable }: { onUnavailable?: () => void }) {
  const location = useLocation();
  const navigate = useNavigate();
  const target = spreadForBookLocation(location.pathname, location.state);
  const [experienceMode, setExperienceMode] =
    useState<ExperienceMode>("read");
  /* The Ignite and Drift cursors ride with three.js. They only ever draw over
     the book, which cannot open before that chunk arrives, so a mode switch
     renders its cursor in the same commit, online or off. */
  const scene = useStageScene();

  const onSettled = useCallback(
    (index: number) => {
      const destination = bookLocationForSpread(index);
      if (destination.pathname !== location.pathname || target !== index) {
        navigate(destination.pathname, {
          replace: true,
          state: destination.state,
        });
      }
    },
    [location.pathname, navigate, target],
  );

  return (
    <main>
      <BookStage
        targetSpread={target}
        onSpreadSettled={onSettled}
        experienceMode={experienceMode}
        onExperienceModeChange={setExperienceMode}
        onUnavailable={onUnavailable}
      />
      {experienceMode === "ignite" ? (
        /* Outside the fallback: the stage is see-through in Ignite, and this is
           the desk behind it, with or without the fire. */
        <div className="ignite-backdrop" aria-hidden>
          <FireBoundary>
            <Suspense fallback={null}>
              <IgniteFire />
            </Suspense>
          </FireBoundary>
        </div>
      ) : null}
      {experienceMode === "ignite" && scene ? <scene.IgniteCursor /> : null}
      {experienceMode === "drift" && scene ? <scene.DriftCursor /> : null}
      <ExperienceDock
        mode={experienceMode}
        onModeChange={setExperienceMode}
      />
    </main>
  );
}
