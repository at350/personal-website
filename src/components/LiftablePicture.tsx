import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type RefObject,
} from "react";
import { backOnPage, liftedSize } from "@/lib/lift";
import { motionOK } from "@/lib/motion";
import "@/styles/lift.css";

type PictureProps = ComponentPropsWithoutRef<"img"> & {
  src: string;
  alt: string;
  width: number;
  height: number;
};

/** Where the picture was pressed, from 0 to 1 across it and down it. */
interface Pressed {
  x: number;
  y: number;
}

/** A picture the reader can lift off its page, to see it larger. */
export function LiftablePicture({ caption, ...picture }: PictureProps & { caption?: string }) {
  const place = useRef<HTMLImageElement>(null);
  const [lifted, setLifted] = useState<Pressed | null>(null);
  return (
    <>
      <button
        type="button"
        className="liftable"
        aria-haspopup="dialog"
        data-lifted={lifted !== null || undefined}
        onClick={({ detail, clientX, clientY, currentTarget }) => {
          // Safari does not focus what is pressed, and the way back needs it.
          currentTarget.focus({ preventScroll: true });
          const { left, top, width, height } = currentTarget.getBoundingClientRect();
          // The keyboard presses no part of it, so it gets the middle.
          const byHand = detail > 0 && width > 0 && height > 0;
          setLifted(
            byHand
              ? { x: (clientX - left) / width, y: (clientY - top) / height }
              : { x: 0.5, y: 0.5 },
          );
        }}
      >
        <img ref={place} {...picture} alt={picture.alt} />{" "}
        <span className="visually-hidden">See it larger</span>
      </button>
      {lifted !== null && (
        <Lifted
          picture={picture}
          caption={caption}
          place={place}
          pressed={lifted}
          onBack={() => setLifted(null)}
        />
      )}
    </>
  );
}

const REACHABLE = { tabIndex: 0, role: "group", "aria-label": "The picture, larger than the window" };

function Lifted({
  picture,
  caption,
  place,
  pressed,
  onBack,
}: {
  picture: PictureProps;
  caption?: string;
  place: RefObject<HTMLImageElement | null>;
  pressed: Pressed;
  onBack: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const table = useRef<HTMLDivElement>(null);
  const print = useRef<HTMLDivElement>(null);
  const leaving = useRef(false);

  const measure = () =>
    liftedSize(picture, place.current?.getBoundingClientRect().width ?? 0, {
      width: window.innerWidth,
      height: window.innerHeight,
    });
  const [size, setSize] = useState(measure);

  useEffect(() => {
    const onResize = () => setSize(measure());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  });

  /** Plays the way between the page and the hand; null where nothing moves. */
  const move = (back: boolean) => {
    const node = print.current;
    if (!node?.animate || !place.current || !motionOK()) return null;
    const onPage = backOnPage(node.getBoundingClientRect(), place.current.getBoundingClientRect());
    const duration = back ? 360 : 520;
    const easing = back ? "cubic-bezier(0.4, 0.05, 0.2, 1)" : "cubic-bezier(0.16, 1, 0.3, 1)";
    const play = (part: Element | null | undefined, from: Keyframe, to: Keyframe) =>
      part?.animate(back ? [to, from] : [from, to], { duration, easing, fill: "both" });
    // One edge comes up first, as when a print is picked up by its corner.
    node.querySelector(".lift__tilt")?.animate(
      [
        { transform: "none", easing: "ease-out" },
        { transform: "perspective(1400px) rotateX(9deg) rotateY(-7deg)", offset: 0.35, easing: "ease-in-out" },
        { transform: "none" },
      ],
      { duration, direction: back ? "reverse" : "normal" },
    );
    play(node.querySelector("img"), { clipPath: onPage.clipPath }, { clipPath: "inset(0% 0%)" });
    play(node.querySelector(".lift__shadow"), { opacity: 0 }, { opacity: 1 });
    for (const part of dialog.current?.querySelectorAll(".lift__desk, .lift__back, .lift__caption") ?? []) {
      play(part, { opacity: 0 }, { opacity: 1 });
    }
    return play(node, { transform: onPage.transform }, { transform: "none" });
  };

  useLayoutEffect(() => {
    dialog.current?.showModal();
    const view = table.current;
    // What was pressed stays under the finger, as far as the picture reaches.
    if (view) {
      view.scrollLeft = pressed.x * view.scrollWidth - view.clientWidth / 2;
      view.scrollTop = pressed.y * view.scrollHeight - view.clientHeight / 2;
    }
    move(false);
    // Once, when it is lifted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const putBack = () => {
    if (leaving.current) return;
    leaving.current = true;
    // Closing gives the focus back to the picture on the page.
    const close = () => dialog.current?.close();
    const landed = move(true)?.finished;
    if (landed) void landed.then(close, close);
    else close();
  };

  const runsPast = size.width > window.innerWidth || size.height > window.innerHeight;

  /* A press anywhere puts it back. The Close button and Escape are the ways
     for a reader without a pointer. */
  return (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <dialog
      ref={dialog}
      className="lift"
      aria-label={picture.alt}
      onClick={putBack}
      onCancel={(event) => {
        event.preventDefault();
        putBack();
      }}
      onClose={onBack}
    >
      <div className="lift__desk" />
      <button type="button" className="lift__back">
        Close
      </button>
      {/* Chrome lets the arrow keys move a picture that runs past the window.
          Safari asks for this first. */}
      <div className="lift__table" ref={table} {...(runsPast && REACHABLE)}>
        <div className="lift__print" ref={print} style={size}>
          <div className="lift__tilt">
            <div className="lift__shadow" />
            <img src={picture.src} alt={picture.alt} decoding="sync" />
          </div>
        </div>
      </div>
      {caption && <p className="lift__caption">{caption}</p>}
    </dialog>
  );
}
