import { Component, Suspense, lazy, useCallback, useEffect, type ReactNode } from "react";
import { BrowserRouter, Route, Routes, useLocation, useNavigate } from "react-router";
import {
  bookLocationForSpread,
  isKnownRoute,
  spreadForBookLocation,
} from "./magazine/folio";
import { spreadFaces } from "./book3d/pageFaces";
import { lateModule } from "./lib/lateModule";

/* The desktop's home: the stage, the dock and, behind them, three.js. Phones
   and the reader never pay for any of it. */
const useBookView = lateModule(() => import("./routes/BookView"));
/* The touch reader is the phone's home, so it loads without three.js. */
const SinglePageView = lazy(() =>
  import("./single/SinglePageView").then((m) => ({ default: m.SinglePageView })),
);
import { refuseBook, useViewportMode } from "./magazine/useViewportMode";
import { ReaderView } from "./routes/ReaderView";
import { WritingPage } from "./routes/WritingPage";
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
      <SingleView
        canOpenBook={canOpenBook}
        onOpenBook={() => setPreference("book")}
        onOpenReader={() => setPreference("reader")}
      />
    );
  }
  return (
    <BookBoundary>
      <BookRoute />
    </BookBoundary>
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
    <Suspense fallback={<div style={{ minHeight: "100vh", background: "#fff" }} />}>
      <SinglePageView
        targetSpread={target}
        onSpreadSettled={onSettled}
        canOpenBook={canOpenBook}
        onOpenBook={onOpenBook}
        onOpenReader={onOpenReader}
      />
    </Suspense>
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

export default function App() {
  return (
    <BrowserRouter basename={routerBasename()}>
      <Meta />
      <Routes>
        <Route path="/writing/:slug" element={<WritingPage />} />
        <Route path="/reader" element={<ReaderRoute />} />
        <Route path="*" element={<IssueView />} />
      </Routes>
      <div className="grain" aria-hidden />
      <CursorOrb />
    </BrowserRouter>
  );
}
