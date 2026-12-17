import { handleFarmAltCount } from '../../services/farm/farmSelection.js';
export default { name:'farm_altcount', async execute(interaction,client,args){ return handleFarmAltCount(interaction,client,args); } };
