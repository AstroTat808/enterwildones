import {invitations} from './admin-cohort.mjs';
const businessHandler = async()=>{await invitations();};
export const config={schedule:'*/10 * * * *'};

import { configuredHandler } from './_settings-runtime.mjs';
export default configuredHandler(businessHandler);
