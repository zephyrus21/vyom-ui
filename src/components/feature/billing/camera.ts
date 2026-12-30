import { create } from "zustand";

/** Whether the camera is reading barcodes. Billing shows it; the scan button of the menus opens it from any page. */
export const useCamera = create<{ open: boolean }>(() => ({ open: false }));
