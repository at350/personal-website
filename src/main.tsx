import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/newsreader";
import "@fontsource-variable/newsreader/wght-italic.css";
import "./styles/fonts.css";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/print-details.css";
import App from "./App";
import { correctAddress } from "./lib/correctAddress";
import { standInForCrash } from "./lib/standInForCrash";
import { followReader } from "./single/firstPage";

correctAddress();
followReader();
createRoot(document.getElementById("root")!, { onUncaughtError: standInForCrash }).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
