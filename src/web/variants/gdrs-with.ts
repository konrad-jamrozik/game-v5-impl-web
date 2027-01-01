/** MENU, The Variant that is tried: the values by which a screen of the simulators works everything out. */
import { gdrsOfVariant, type GdrCatalog, type RulesVariant } from '../../engine/index.ts';

/** The GDRs with a Variant. The one that is tried was found to be right before, so there is always such a catalog. */
export function gdrsWith(variant: RulesVariant | null): GdrCatalog {
  const gdrs = gdrsOfVariant(variant);
  if (!gdrs.ok) {
    throw new Error(gdrs.error.message);
  }
  return gdrs.value;
}
