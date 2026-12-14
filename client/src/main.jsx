import { createRoot } from "react-dom/client";
import "@fontsource/mukta/400.css";
import "@fontsource/mukta/500.css";
import "@fontsource/mukta/600.css";
import "@fontsource/rajdhani/500.css";
import "@fontsource/rajdhani/600.css";
import "./app.css";
import { lazy, Suspense } from "react";
import App from "./App.jsx";

// Sara phone app (phone/): sirf call wali screen.
const CallApp = lazy(() => import("./CallApp.jsx"));
const onPhone = /SarhaPhone\//.test(navigator.userAgent);
import { startTheme } from "./theme.js";
import { startLook } from "./look.js";

startTheme();
startLook();

createRoot(document.getElementById("root")).render(
  onPhone ? (
    <Suspense fallback={null}>
      <CallApp />
    </Suspense>
  ) : (
    <App />
  ),
);
