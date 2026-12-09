import type {AssetClass,Model} from './types';
export const MODEL_COLORS:Record<Model,string>={Markowitz:'#172033','DCC-GARCH':'#0072B2','aDCC-GJR-GARCH':'#009E73','aDCC-EGARCH':'#D55E00'};
export const CLASS_COLORS:Record<AssetClass,string>={Acao:'#173F5F','ETF bolsa':'#0F6F78',FII:'#658C9C','ETF renda fixa':'#7A6F9B',Cambio:'#C96A2B',Cripto:'#8A8F98'};
export const RISK_COLORS={predicted:'#173F5F',realized:'#0F6F78'};
