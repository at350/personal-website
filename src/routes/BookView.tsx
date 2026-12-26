import { Suspense, lazy, useCallback, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { BookStage } from "@/book3d/BookStage";
import { useStageScene } from "@/book3d/stageScene";
import { ExperienceDock, type ExperienceMode } from "@/components/ExperienceDock";
import { bookLocationForSpread, spreadForBookLocation } from "@/magazine/folio";

/* The Blaze fire background (WebGL) loads only once Ignite is chosen. */
const Blaze = lazy(() =>
  import("@/components/canvasui/Blaze").then((m) => ({ default: m.Blaze })),
);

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
        <Suspense fallback={null}>
          <div className="ignite-blaze" aria-hidden>
            <Blaze
              height={0.97}
              distortion={0.6}
              distortionScale={0.5}
              speed={1}
              sparks={0.5}
              sparkDensity={1.5}
              sparkSize={1}
              layers={4}
              smoke={0.5}
              glow={1.5}
              sparkColor={[1, 0.4, 0.051]}
              smokeColor={[1, 0.4314, 0.102]}
              style={{ width: "100%", height: "100%" }}
            >
              {null}
            </Blaze>
          </div>
        </Suspense>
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
