import type { MessageKey } from "../i18n";
import { brainSeries } from "./brain-series";

export interface RadiologySeries {
  targetId: string;
  modelIds?: readonly string[];
  title?: MessageKey;
  additionalTargetIds?: readonly string[];
  excludedIds?: readonly string[];
  landmarkIds?: readonly string[];
  initialPosition?: number;
}

const spanningSpinalLigaments = [
  "za:a3e8f6d97e3a95dc", "za:cdcd714581b8ccdf", "za:d3d9ed7aa2811b2a",
  "za:00388a1811839b24", "za:86eda4588164348a", "za:d5b4d41410d07c44",
];

export const radiologySeries: readonly RadiologySeries[] = [
  brainSeries,
  { targetId: "collection:0419c059f333e112",
    excludedIds: [
      "za:b50e8234ce8fbe65", "za:f2224d84526b1369", "za:c0c1e24193dd891f", "za:52def54c491b3dcf",
      "za:88a7c47b0d2e950e", "za:2f14980f036702ce", "za:de4c103a7772c1e3", "za:17d3785499893565",
      "za:62b8d786438229d0", "za:dac46cbe67b04450", "za:8161802b5bcc03be", "za:fe39c12c2227a1ea",
    ],
    landmarkIds: [
      ...brainSeries.landmarkIds,
      "za:8e8f88fe40d45d19", "za:6196f4850bc8e322", "za:adef6b509aa6600e",
      "za:de51bcc0183f9162", "za:6d36daa5e52931c7", "za:db74fa73231269a8",
      "za:a74c6306255a956f", "za:7a850ff504f5d0a8",
      "za:fe74df8d864e86ce", "za:fb13b8ec6a77c540",
      "za:4339d36068e15606", "za:71175898a70b9e64",
      "za:085615d1342a1c8d", "za:b82ab3094429fccf",
    ] },
  { targetId: "collection:75ab39af73cd3c0a" },
  { targetId: "collection:49806e6e1c9012c0",
    additionalTargetIds: ["collection:0c293f42b9fbad9a"],
    excludedIds: [
      ...spanningSpinalLigaments,
      "za:1216a7f2f619366f", "za:6c12c4f108a2f519", "za:b50e8234ce8fbe65",
      "za:f2224d84526b1369", "za:6b165149cb45a181", "za:462fe7a259efc858",
      "za:9e8042bc722bc446", "za:73cd68c0579f460e", "za:c6723ea99f967276", "za:77136aaf70a749b2",
      "za:e68c5d0167858d65", "za:59356aa0f29bad30", "za:4761270a220b4028", "za:5879425ffa9dc318",
      "za:c0c1e24193dd891f", "za:52def54c491b3dcf",
    ],
    landmarkIds: [
      "za:0ae71842d58abc4e", "za:9cf0878d5d75e918",
      "za:c81aa8c7691f2b83", "za:fb939154a41782c4",
      "za:bd73b4c09e74fdbe", "za:22a0c57970604c1b",
      "za:c72c39d42f9e847f", "za:78b3e35a4bfca581",
      "za:93a28e6cad4a9359", "za:5dd3774f022d3797",
      "za:7fb5720fb1239ed9", "za:fcd977845f4183e5",
      "za:3e0eee8778a5f234", "za:bff9085efefcb3fb", "za:dc49017304bfab11",
      "za:8a947f4284315cbe", "za:63fa4563c47f6b2f",
    ] },
  { targetId: "collection:f1aa8e205cb8752b",
    additionalTargetIds: ["collection:2cf0b96099745444", "collection:93da1bf10e4405d0"],
    excludedIds: [...spanningSpinalLigaments, "za:4f6e3b057d4b5e06", "za:f1d21b4ce118f399", "za:9daa6cc5017f3765"],
    landmarkIds: [
      "za:05ffc920dd6517bb", "za:0667ce7832fc9367", "za:915a592641ffe9b0",
      "za:984141fb35e90177", "za:2de3d6737090b6f5",
      "za:32e5d7e1d2f0827a", "za:193609cfd1bfefe7", "za:3d79616613fd1f75",
      "za:98b69a9c644f4c9f", "za:3db84755bd91a2bb", "za:719a0a9f5096a2c2",
      "za:a2b7788ebd2225c6",
      "za:103f722cc14b6d08", "za:077a19a0d00ebe83", "za:e1c2f695621baf7b", "za:08395ee34200cd80",
      "za:ecb1f7dbc175da67", "za:e3f0a4de64962f60", "za:20e95e2499fd1777", "za:84f5b2614efc41f9",
      "za:235aff25d47f45e6", "za:fe40150f8e263b25", "za:be0449a3e41911a4", "za:d0a286ba14e27b81",
      "za:39310f10f871f03e", "za:ddbf6c72bc29c572", "za:18b015b2b8a113e3", "za:792ba4c0105fcd61",
    ] },
  { targetId: "collection:2cf0b96099745444" },
  { targetId: "collection:563064b4625834fd" },
  { targetId: "collection:a054dc393811c9a9",
    additionalTargetIds: ["collection:298c9125674bfb98"],
    excludedIds: [...spanningSpinalLigaments, "za:4f6e3b057d4b5e06"],
    landmarkIds: [
      "za:f4ed8b7ee1271f34", "za:035c20b45f92da30", "za:73e0f83df8e16452",
      "za:10936d4af092f3e9", "za:b78c776637b5b1e5", "za:ee4b9c9d9e5d4898",
      "za:8ef65bfe59811008", "za:a342056b09a320a2", "za:78c981c530d773bf",
      "za:73e0cefc541f1b82", "za:9f75de04677fd3d5", "za:d8a2603f0e6f08f1",
      "za:5edf4038bc9422c2", "za:fc01578188b5b6ca", "za:18c54b5e42d72466",
      "za:a268f2cafbd46c75", "za:383d4717457a611b", "za:50d6b6d1e9bdaec2",
      "za:9b3e08dcf3827b70", "za:cfb0a2a0fed8f03f",
    ] },
  { targetId: "collection:843724defe2bfe99" },
  { targetId: "collection:0a73e1b6ac8e23bf" },
  { targetId: "collection:298c9125674bfb98" },
  { targetId: "collection:f85e91cfe732f616" },
  { targetId: "collection:cd9d756c2e59e8b2" },
  { targetId: "collection:53f255703c836e0e" },
  { targetId: "collection:2e7ed0728bd84f38" },
  { targetId: "collection:517a8bfd607e6443", initialPosition: 25 },
  { targetId: "collection:aa071a296e04d5bf", initialPosition: 50 },
  { targetId: "collection:b6738d20d40edcfc" },
];

export const radiologyTargetIds = radiologySeries.map(series => series.targetId);
