import { nl } from "@blocknote/core/locales";
import { locales as kolommen } from "@blocknote/xl-multi-column";
import { t } from "@/lib/teksten";

/**
 * De Nederlandse teksten van de editor, met gewone zinhoofdletters (PB-14) en de woorden waar mensen echt op zoeken: de
 * vinkjeslijst vind je ook met "checklist", "todo" en "vinkje".
 */
const menu = nl.slash_menu;
const multi = kolommen.nl.slash_menu;
const heet = <T extends { title: string }>(item: T, title: string): T => ({ ...item, title });

export const dictionary = {
  ...nl,
  slash_menu: {
    ...menu,
    numbered_list: heet(menu.numbered_list, t("slash.genummerd")),
    toggle_list: heet(menu.toggle_list, t("slash.uitklapLijst")),
    toggle_heading: heet(menu.toggle_heading, t("slash.uitklapKop", { n: 1 })),
    toggle_heading_2: heet(menu.toggle_heading_2, t("slash.uitklapKop", { n: 2 })),
    toggle_heading_3: heet(menu.toggle_heading_3, t("slash.uitklapKop", { n: 3 })),
    check_list: { ...menu.check_list, title: t("slash.vinkjes"), subtext: t("slash.vinkjes.uitleg"), aliases: [...menu.check_list.aliases, "checklist", "controlelijst", "todo", "to-do", "vinkje", "afvinken"] },
  },
  multi_column: {
    ...kolommen.nl,
    slash_menu: {
      ...multi,
      two_columns: heet(multi.two_columns, t("slash.kolommen2")),
      three_columns: heet(multi.three_columns, t("slash.kolommen3")),
    },
  },
};
