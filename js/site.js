import { mountEssayExport } from "./export-doc.js";
import { mountReadingUx } from "./reading-ux.js";
import { mountEssayTransfer } from "./transfer.js";
import { mountThemeToggle } from "./theme.js";
import { mountBackToTop } from "./to-top.js";

mountThemeToggle(document);
mountReadingUx(document);
mountEssayExport(document);
mountEssayTransfer(document);
mountBackToTop(document);
