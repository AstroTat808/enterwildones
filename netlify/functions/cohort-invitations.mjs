import {invitations} from './admin-cohort.mjs';
export default async()=>{await invitations();};
export const config={schedule:'*/10 * * * *'};
