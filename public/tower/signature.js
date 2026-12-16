// Dream Signature: the render, its floor bands (bottom floor first) and each flat's outline on the typical floor plan.
window.TOWER = {
  code: 'SIGNATURE', name: 'Dream Signature', place: 'Oshiwara, Mumbai',
  elevation: { src: 'signature-elevation.jpg', w: 990, h: 1520, // the residential face from the top floor's top edge to the podium; floors are spread evenly over it
    face: { top: 107, bottom: 1164, profile: [[123, 636, 839], [155, 604, 850], [188, 504, 851], [220, 449, 851], [252, 395, 863], [284, 341, 863], [316, 298, 862], [348, 291, 859], [380, 170, 859], [412, 160, 859], [444, 145, 868], [476, 122, 859], [508, 122, 859], [541, 120, 859], [573, 122, 859], [605, 122, 859], [637, 122, 861], [669, 120, 861], [701, 122, 862], [733, 122, 863], [765, 121, 863], [797, 121, 861], [829, 122, 859], [861, 122, 868], [892, 121, 859], [924, 121, 859], [957, 121, 859], [988, 121, 859], [1020, 120, 859], [1052, 121, 859], [1084, 121, 859], [1116, 121, 859], [1148, 120, 860]] } },
  // each wing's half of the typical floor plan; outlines below are in the whole plan's 2000 x 626 space
  plan: { w: 2000, h: 626, wings: { A: { src: 'signature-plan-a.jpg', x: 0, w: 1000 }, B: { src: 'signature-plan-b.jpg', x: 1000, w: 1000 } } },
  // 3D walkthroughs, by flat position on the floor (A-1 … B-8) or by type ('2 BHK'): a YouTube or Vimeo link, or a video file in /tower
  walkthroughs: {},
  // each flat's close-up: image and the part of the plan it shows (x, y, w, h)
  closeups: {"A-1": ["signature-flat-a1.jpg", 332, 42, 236, 268], "A-2": ["signature-flat-a2.jpg", 542, 64, 241, 186], "A-3": ["signature-flat-a3.jpg", 750, 62, 266, 188], "A-4": ["signature-flat-a4.jpg", 672, 322, 301, 211], "A-5": ["signature-flat-a5.jpg", 462, 322, 246, 191], "A-6": ["signature-flat-a6.jpg", 232, 322, 256, 191], "A-7": ["signature-flat-a7.jpg", 2, 284, 256, 324], "A-8": ["signature-flat-a8.jpg", 2, 22, 256, 294], "B-1": ["signature-flat-b1.jpg", 1697, 82, 303, 228], "B-2": ["signature-flat-b2.jpg", 1692, 322, 308, 211], "B-3": ["signature-flat-b3.jpg", 1482, 322, 241, 196], "B-4": ["signature-flat-b4.jpg", 1257, 322, 246, 196], "B-5": ["signature-flat-b5.jpg", 1032, 322, 256, 211], "B-6": ["signature-flat-b6.jpg", 982, 62, 221, 188], "B-7": ["signature-flat-b7.jpg", 1172, 64, 244, 186], "B-8": ["signature-flat-b8.jpg", 1382, 42, 236, 268]},
  // flat outlines on the plan (x,y pairs), and the type and RERA carpet area printed on it (used when the ERP has none)
  flats: {
    'A-1': ['350,60 550,60 550,292 495,292 495,235 350,235', '2 BHK compact', 532],
    'A-2': ['560,82 765,82 765,232 560,232', '1 BHK', 411],
    'A-3': ['768,80 998,80 998,232 768,232', '1 BHK', 411],
    'A-4': ['690,340 955,340 955,515 690,515', '2 BHK', 625],
    'A-5': ['480,340 690,340 690,495 480,495', '1 BHK', 411],
    'A-6': ['250,340 470,340 470,495 250,495', '1 BHK', 411],
    'A-7': ['20,302 240,302 240,590 20,590', '2.5 BHK compact', 859],
    'A-8': ['20,40 240,40 240,298 20,298', '2.5 BHK compact', 859],
    'B-1': ['1715,140 1840,140 1840,100 1985,100 1985,240 1850,240 1850,292 1715,292', '2 BHK', 625],
    'B-2': ['1710,340 1990,340 1990,515 1710,515', '2 BHK', 625],
    'B-3': ['1500,340 1705,340 1705,500 1500,500', '1 BHK', 450],
    'B-4': ['1275,340 1485,340 1485,500 1275,500', '1 BHK', 450],
    'B-5': ['1050,340 1270,340 1270,515 1050,515', '2 BHK', 625],
    'B-6': ['1000,80 1185,80 1185,232 1000,232', '1 BHK', 411],
    'B-7': ['1190,82 1398,82 1398,232 1190,232', '1 BHK', 411],
    'B-8': ['1400,140 1465,140 1465,60 1600,60 1600,235 1460,235 1460,292 1400,292', '2 BHK compact', 532],
  },
};
