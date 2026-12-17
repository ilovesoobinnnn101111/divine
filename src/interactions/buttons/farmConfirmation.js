import { handleFarmAltEdit, handleFarmConfirm } from '../../services/farm/farmSelection.js';
export default [
 {name:'farm_altedit',async execute(i,c,args){return handleFarmAltEdit(i,c,args);}},
 {name:'farm_confirm',async execute(i,c,args){return handleFarmConfirm(i,c,args);}}
];
