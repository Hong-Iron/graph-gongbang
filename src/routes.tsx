import type { RouteObject } from "react-router";
import App from "./App";
import Home from "./pages/Home";

// Every page of the app is listed here, and only here.
export const routes: RouteObject[] = [
  {
    element: <App />,
    children: [{ path: "*", element: <Home /> }],
  },
];
