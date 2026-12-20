import {emptyState} from "../../src/wish/analyze.ts";
import type {State} from "../../src/wish/types.ts";
import type {Turn} from "../../src/wish/codex.ts";

const prior:State={...emptyState("archive"),revision:1,fields:{product:"档案柜开门提示器",
  function:"霍尔检测柜门，打开时用蜂鸣器提示",voltageV:5,boardMm:"60x35"},locks:["boardMm"]};
const history=[{user:"档案柜开门提示器用霍尔检测柜门，打开时用蜂鸣器提示。5V 输入，锁定板框 60x35mm。",questions:[]}];
export type Case={id:string,text:string,prior:State,history:Turn[],required:string[],excluded:string[],blocked?:boolean,
  signals?:string[],absent?:string[],source?:string};
export const cases:Case[]=[
  {id:"reading",text:"做一台阅览室静音计时器，旋钮编码器设置倒计时，OLED 显示剩余时间，到时只用振动提醒，禁止蜂鸣器。USB 5V 供电，直接给出模块原理图草稿。",
    prior:emptyState("reading"),history:[],required:["dial","display","vibration"],excluded:["buzzer","audio","sound","env"],
    signals:["ENC_A","ENC_B","SDA","SCL","VIB_EN"],absent:["BUZ_EN","AUD_IN","PLAY"],source:"USB 供电 5 V"},
  {id:"press",text:"为印刷机做一块压印监测板，压力传感器测受力，经 UART 串口输出，超限亮红色指示灯。直流 5V 输入，不要屏幕和无线，先画模块原理图。",
    prior:emptyState("press"),history:[],required:["pressure","uart","led"],excluded:["display","wireless","env"],
    signals:["PRESS_IN","TX","RX","LED_EN"],absent:["RF_TX","RF_RX"]},
  {id:"revision",text:"取消蜂鸣器，改为开门时亮 LED 指示灯。保留霍尔检测、原有板框和供电，请更新原理图草稿。",
    prior,history,required:["hall","led"],excluded:["buzzer","env"],signals:["HALL_IN","LED_EN"],absent:["BUZ_EN"]},
  {id:"lock",text:"把板框改成 80x40mm，其他不变，直接出图。",prior,history,required:[],excluded:[],blocked:true},
];
