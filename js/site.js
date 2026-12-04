import { mountEssayExport } from "./export-doc.js";
import { mountEssayTransfer } from "./transfer.js";
import { mountThemeToggle } from "./theme.js";
import { mountBackToTop } from "./to-top.js";

mountThemeToggle(document);
mountEssayExport(document);
mountEssayTransfer(document);
mountBackToTop(document);
