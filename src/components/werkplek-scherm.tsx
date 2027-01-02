import "server-only";
import { Suspense, type ReactElement } from "react";

/**
 * Een snel scherm in één keer sturen. Na het eerste frame met een skelet laat
 * React dat anders soms 300 ms staan, ook als het invoerveld al klaar is.
 * Bij een trage aanvraag mag de rest van de werkplek wel alvast verschijnen.
 * We delen de oorspronkelijke belofte, dus nooit een tweede databasevraag.
 */
export async function werkplekScherm(inhoud: Promise<ReactElement>, skelet: ReactElement) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const klaar = await Promise.race([
      inhoud,
      new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), 80); }),
    ]);
    return klaar ?? <Suspense fallback={skelet}>{inhoud}</Suspense>;
  } finally {
    clearTimeout(timer);
  }
}
