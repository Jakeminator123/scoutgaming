export type AdminTab = {id:string;label:string};
export {adminNavigationGroups,adminMenuLinks,adminDealerTabs,adminDealerSteps,environmentHref,adminCompanyTabs,adminRoomTabs,adminAccountTabs,adminSystemTabs,
  adminMaterialFilters,adminMaterialFilterId,materialHref,adminCompanyListTabs,adminTabId} from '../../../../../packages/navigation/admin-navigation.mjs';
import {adminMenuLinks} from '../../../../../packages/navigation/admin-navigation.mjs';
export const adminPageLabels:Record<string,string> = Object.fromEntries(adminMenuLinks.map(link=>[link.href,link.label]));
