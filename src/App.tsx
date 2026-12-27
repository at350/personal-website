import { Component, useCallback, useEffect, useLayoutEffect, type ReactNode } from "react";
import { BrowserRouter, Route, Routes, useLocation, useNavigate } from "react-router";
import {
  bookLocationForFace,
  faceForBookLocation,
  isKnownRoute,
  spreadForBookLocation,
} from "./magazine/folio";
import { spreadFaces } from "./book3d/pageFaces";
import { lateModule } from "./lib/lateModule";

/* The desktop's home: the stage, the dock and, behind them, three.js. Phones
   and the reader never pay for any of it. */
const useBookView = lateModule(() => import("./routes/BookView"));
import { refuseBook, useViewportMode } from "./magazine/useViewportMode";
import { ReaderView } from "./routes/ReaderView";
import { PrintSheet } from "./routes/PrintSheet";
import { WritingPage } from "./routes/WritingPage";
import { CaseStudyPage } from "./routes/CaseStudyPage";
import { NotFound } from "./routes/NotFound";
import { applyMeta } from "./lib/meta";
import { routerBasename } from "./lib/basePath";
import { CursorOrb } from "./components/CursorOrb";
import { EntryStage } from "./components/EntryLoader";
/* The dock and the mode cursors live in the book's chunks, but their
   stylesheets stay in the entry CSS, exactly where their static imports used
   to put them: a stylesheet inserted when a chunk arrives would reorder the
   cascade. */
import "./styles/experience-dock.css";
import "./styles/ignite.css";
import "./styles/drift.css";
/* The touch reader is the phone's home. It weighs less than one picture, so it
   rides in the entry: a chunk of its own cost a phone a round trip and a blank
   frame before the first page. Imported last but for the reader's own colours,
   so single.css still follows every other sheet, exactly where its chunk's
   link used to land. */
import { SinglePageView } from "./single/SinglePageView";
import "./styles/forced-colors.css";
import { paintPicturesAtOnce, resumeReader, retireFirstPage } from "./single/firstPage";

function IssueView() {
  const location = useLocation();
  const { mode, setPreference, canOpenBook } = useViewportMode();

  if (!isKnownRoute(location.pathname)) return <NotFound />;
  if (mode === "reader") {
    return (
      <ReaderView
        canOpenBook={canOpenBook}
        onOpenBook={() => setPreference("book")}
        onOpenPages={() => setPreference("single")}
      />
    );
  }
  if (mode === "single") {
    return (
      <>
        <SingleView
          canOpenBook={canOpenBook}
          onOpenBook={() => setPreference("book")}
          onOpenReader={() => setPreference("reader")}
        />
        <PrintSheet />
      </>
    );
  }
  return (
    <>
      <BookBoundary>
        <BookRoute />
      </BookBoundary>
      <PrintSheet />
    </>
  );
}

function SingleView({
  canOpenBook,
  onOpenBook,
  onOpenReader,
}: {
  canOpenBook: boolean;
  onOpenBook: () => void;
  onOpenReader: () => void;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const target = spreadForBookLocation(location.pathname, location.state);
  const targetFace = faceForBookLocation(location.pathname, location.state);

  const onSettled = useCallback(
    (face: number) => {
      const destination = bookLocationForFace(face);
      if (destination.pathname !== location.pathname || targetFace !== face) {
        navigate(destination.pathname, {
          replace: true,
          state: destination.state,
        });
      }
    },
    [location.pathname, navigate, targetFace],
  );

  return (
    <SinglePageView
      targetSpread={target}
      targetFace={targetFace}
      onFaceSettled={onSettled}
      canOpenBook={canOpenBook}
      onOpenBook={onOpenBook}
      onOpenReader={onOpenReader}
    />
  );
}

/** When part of the book's code never arrives, the reader opens instead: it
    is in the entry, so it is always at hand. */
class BookBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    refuseBook();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function BookRoute() {
  const location = useLocation();
  const view = useBookView();
  if (view) return <view.BookView onUnavailable={refuseBook} />;
  const target = spreadForBookLocation(location.pathname, location.state);
  return <EntryStage pages={spreadFaces(target).length} />;
}

function ReaderRoute() {
  const navigate = useNavigate();
  const { setPreference, canOpenBook } = useViewportMode();
  return (
    <ReaderView
      canOpenBook={canOpenBook}
      onOpenBook={() => {
        setPreference("book");
        navigate("/");
      }}
      onOpenPages={() => {
        setPreference("single");
        navigate("/");
      }}
    />
  );
}

function Meta() {
  const location = useLocation();
  useEffect(() => {
    applyMeta(location.pathname);
  }, [location.pathname]);
  return null;
}

/* Last in the tree, so its effects follow every page's own. What the static
   page has shown by now, the app's first frame must show too, and where the
   reader was in it. */
function FirstPageRetired() {
  useLayoutEffect(() => {
    paintPicturesAtOnce(document);
    resumeReader();
  }, []);
  useEffect(retireFirstPage, []);
  return null;
}

export default function App() {
  return (
    <BrowserRouter basename={routerBasename()}>
      <Meta />
      <Routes>
        <Route path="/writing/:slug" element={<WritingPage />} />
        <Route path="/projects/:id" element={<CaseStudyPage />} />
        <Route path="/reader" element={<ReaderRoute />} />
        <Route path="*" element={<IssueView />} />
      </Routes>
      <div className="grain" aria-hidden />
      <CursorOrb />
      <FirstPageRetired />
    </BrowserRouter>
  );
}
