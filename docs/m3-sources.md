# M3 · 干燥盒采集板的选型依据

覆盖 Type-C 5 V 供电、3.3 V 逻辑、双层 PCB、一个或两个温湿度测点。下表收录 18 个候选料号。传感器、主控和母座各选一款，其他物料按主控、测点数及输出要求增减。位号仅用于估算，后续需与实际工程对照。

## 主控的引脚分配

两款主控均为 TSSOP-20。下表中的数字为物理脚号。选型时应同时查封装列、复用表和具体子型号脚注。

| 主控及商品页 | I²C1 时钟 / 数据 | 串口发送 / 接收 | 选型依据 |
|---|---|---|---|
| [STM32F030F4P6 · C32908](https://item.szlcsc.com/33873.html) | PA9（17）/ PA10（18），AF4 | USART1，PA2（8）/ PA3（9），AF1 | 16 KB Flash，4 KB RAM。查 [ST DS9773 Rev 5，表 11、12、16](https://www.st.com/resource/en/datasheet/stm32f030f4.pdf#page=28) |
| [STM32G030F6P6 · C724040](https://item.szlcsc.com/769428.html) | PB6（20）/ PB7（1），AF6 | USART2，PA2（9）/ PA3（10），AF1 | 32 KB Flash，8 KB RAM。查 [ST DS12991 Rev 6，图 4 及引脚复用表](https://www.st.com/resource/en/datasheet/stm32g030f6.pdf#page=29) |

F030F4 属于 x4。DS9773 表 11 的脚注 5 和表 16 的脚注 1 将 PF0、PF1 的 I²C 复用限定在 xC。使用内部时钟也无法解除这一限制。按上表分配可让 I²C1 和串口同时工作。G030F6 的第 20 脚与 PB5 共用，第 1 脚与 PB8 共用，固件应保持同脚的其他端口为高阻。两款主控的供电脚和信号脚不同，更换型号后需重新核对网表与布线。

## 传感器与接口

| 用途 | 商城型号及料号 | 规格与选择条件 |
|---|---|---|
| 温湿度 | [SHT30-DIS-B2.5KS · C77361](https://item.szlcsc.com/78489.html) | 典型湿度误差 ±2 %RH，0–65 ℃ 典型温度误差 ±0.2 ℃ |
| 温湿度 | [SHT31-DIS-B2.5kS · C80862](https://item.szlcsc.com/82012.html) | 典型湿度误差 ±2 %RH，0–90 ℃ 典型温度误差 ±0.2 ℃。干燥盒示例指定此系列 |
| 温湿度 | [SHT35-DIS-B2.5KS · C90161](https://item.szlcsc.com/91346.html) | 典型湿度误差 ±1.5 %RH，20–60 ℃ 典型温度误差 ±0.1 ℃ |
| U4 稳压 | [ME6211C33M5G-N · C82942](https://item.szlcsc.com/84106.html) | SOT-23-5，固定 3.3 V，核对使能脚及压差。[微盟规格书](https://atta.szlcsc.com/upload/public/pdf/source/20250530/60CE153C45E33CC3B9EA78DF6714D2EA.pdf) |
| J1 电源母座 | [TYPE-C 6P QTWT · C7507407](https://item.szlcsc.com/8598429.html) | 卧贴 6P，仅取电。[尺寸图](https://atta.szlcsc.com/upload/public/pdf/source/20251215/1F9DD5074AE00C1B40990D810D1347BD.pdf) |
| J1 电源母座 | [TYPE-C 6PIN DT · C7507408](https://item.szlcsc.com/8598430.html) | 卧贴 6P，须单独核对固定脚、焊盘和板边距离。[尺寸图](https://atta.szlcsc.com/upload/public/pdf/source/20251215/D83A488753FF31A69882E981A375A7F8.pdf) |
| J2 串口 | [KH-2.54PH180-1X3P-L11.5 · C2932698](https://item.szlcsc.com/3278219.html) | 直插 1×3，间距 2.54 mm，仅选串口时计入。预留 TX、RX、GND |
| D1 指示灯 | [KT-0603R · C2286](https://item.szlcsc.com/2659.html) | 0603 红光。灯光输出或锁定灯位时计入一颗，实际亮度待验证 |

三款传感器均为 DFN-8-EP，2.5 × 2.5 mm。按 [Sensirion SHT3x-DIS 数据手册第 2、6、8–9 页](https://admin.sensirion.com/media/documents/213E6A3B/63A5A569/Datasheet_SHT3x_DIS.pdf#page=2) 核对供电、精度曲线和接线。典型值受环境条件限制。双测点采用固定 7 位地址，U1 的 ADDR 接低电平选 0x44，U2 接高电平选 0x45。第三颗需另行设计寻址方案。

## 阻容与用量

以下均为 0603。电阻选用厚声 ±1%、100 mW 系列，电容标称容差 ±10%。数量均按单板计算。

| 位号 | 商城型号及料号 | 规格与用量 |
|---|---|---|
| R1、R2 | [0603WAF5101T5E · C23186](https://item.szlcsc.com/23913.html) | 5.1 kΩ，CC1、CC2 各自下拉到地。参见 [ST AN5225](https://www.st.com/resource/en/application_note/an5225-usb-typec-and-power-delivery-technology-stmicroelectronics.pdf#page=10) |
| R3、R4 | [0603WAF4701T5E · C23162](https://item.szlcsc.com/23889.html) | 4.7 kΩ，SCL、SDA 各上拉至 3.3 V。两个测点共用一组 |
| R5 | [0603WAF1002T5E · C25804](https://item.szlcsc.com/26547.html) | 10 kΩ，F030F4 的 BOOT0 下拉一颗 |
| R6 | [0603WAF1001T5E · C21190](https://item.szlcsc.com/21904.html) | 1 kΩ，选 D1 时串联一颗 |
| C1–C4 | [CC0603KRX7R9BB104 · C14663](https://item.szlcsc.com/15331.html) | 100 nF、50 V、X7R。主控电源、复位各一颗，每个传感器就近一颗 |
| C5–C7 | [CC0603KRX7R7BB105 · C106248](https://item.szlcsc.com/107463.html) | 1 µF、16 V、X7R。稳压器输入输出各一颗，F030F4 的 VDDA 再加一颗 |
| C8 | [CL10A475KP8NNNC · C1705](https://item.szlcsc.com/2057.html) | 4.7 µF、10 V、X5R，主控电源一颗 |
| C9 | [CL10B103KB8NNNC · C1589](https://item.szlcsc.com/1941.html) | 10 nF、50 V、X7R，F030F4 的 VDDA 一颗 |

F030F4 的 VDD 和 VDDA 分开去耦，参见 [ST AN4325 第 6 页](https://www.st.com/resource/en/application_note/an4325-getting-started-with-stm32f030xx-and-stm32f070xx-series-hardware-development-stmicroelectronics.pdf#page=6)。G030F6 的第 4 脚共用 VDD/VDDA，参见 [DS12991 第 39 页](https://www.st.com/resource/en/datasheet/stm32g030f6.pdf#page=39)。

## M4 画图前的复核清单

- 对照原厂封装图逐脚确认符号和焊盘，检查电源、地、复位、启动、SWD 调试及空脚处理。核对锁定的接口、灯位和外壳开孔。
- 按峰值负载和环境温度核算稳压器压差与功耗。核实陶瓷电容在直流偏压下的有效值，确认是否需要增加保护器件。
- 根据总线速率和实际电容复算上拉阻值，检查已有设备是否占用地址。传感器应远离主控和稳压器热源，核对通气路径。
- [商城快照](../src/parts/snapshot.json) 保留商品链接、数据手册、展示价、采集时间和库存。[选型代码](../src/parts/select.ts) 决定组合与用量。投板前应核对当批阶梯价、供货情况和实际工程 BOM。
