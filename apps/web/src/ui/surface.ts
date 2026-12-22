import {createContext} from "react";
// React context follows popups through their portals, unlike a CSS ancestor.
export const Surface=createContext<"grid"|undefined>(undefined);
