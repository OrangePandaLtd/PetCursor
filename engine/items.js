"use strict";
// Dimensions are relative to a paw-sized grip radius. Keep long objects
// upright while their ends swing, and roll round objects with the pointer.
(() => {
  const items = new Map(PetRuntime.pets.map((p) => [p.id, p.item]));
  PetRuntime.drawItem = (ctx, coat, x, y, radius, angle = 0) => {
    const item = coat === "file" ? "file" : items.get(coat) || "yarn";
    if (item === "none") return;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(radius, radius);
    ctx.rotate(
      ["ball", "yarn"].includes(item) ? angle : -0.4 + Math.sin(angle) * 0.16,
    );
    ctx.lineCap = ctx.lineJoin = "round";
    function shape(d, fill, color = "#fffaf3", width = 0.15) {
      const path = new Path2D(d);
      ctx.fillStyle = fill;
      ctx.fill(path);
      if (color) {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.stroke(path);
      }
    }
    function line(d, color, width = 0.11) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke(new Path2D(d));
    }
    switch (item) {
      case "file":
        shape("M-.76 -1.02 H.24 L.79 -.49 V1 H-.76Z", "#80caff");
        shape("M.24 -1 V-.49 H.76Z", "#e1f6ff", null);
        line("M-.42 -.12H.42M-.42 .23H.42M-.42 .58H0", "#245680");
        break;
      case "bamboo":
        shape("M-1.5 -.12 L1.32 -.25 L1.38 .14 L-1.43 .25 Z", "#87b94b");
        line("M-.67 -.14L-.64 .19 M.39 -.17L.42 .13", "#385e33");
        shape("M.4 -.16Q.54 -1.18 1.53 -.94 Q1.25 -.12 .4 -.16Z", "#4f973b");
        shape("M-.65 .16Q-.08 .15 .25 .95Q-.72 .88 -.65 .16Z", "#76b439");
        break;
      case "apple":
        shape(
          "M0 -.56C1.25 -1.14 1.15 .69 .36 .93L0 .87L-.39 .92C-1.23 .57 -1.17 -1.14 0 -.56Z",
          "#e4484f",
        );
        line("M-.04 -.45L.06 -1.03", "#6a4532", 0.17);
        shape("M0 -.85Q.15 -1.48 .92 -.96Q.54 -.48 0 -.85Z", "#63b056", null);
        line("M-.57 -.18Q-.65 .06 -.54 .21", "#ffb7a2", 0.17);
        break;
      case "shell":
        shape(
          "M-.44 .69L-1 -.22Q-1.09 -.66 -.64 -.66Q-.5 -1 -.22 -.86Q.06 -1.25 .36 -.87Q.82 -.91 .8 -.56Q1.17 -.44 .99 -.1L.39 .72L.52 .96H-.55Z",
          "#f7b490",
        );
        line(
          "M-.62 -.47L-.2 .46 M-.2 -.67L-.08 .52 M.3 -.65L.05 .5 M.69 -.35L.2 .48 M-.37 .72H.37",
          "#b86770",
          0.1,
        );
        break;
      case "stick":
        shape(
          "M-1.52 -.16L.4 -.16L.95 -.72L1.14 -.51L.84 -.17L1.52 -.15L1.47 .23L-1.48 .2Z",
          "#995936",
        );
        line("M-1.27 -.04L.43 -.03M.75 -.26L.95 -.49", "#ebb581");
        break;
      case "bone": {
        const outline =
          "M-.92 -.29C-1.13 -.29 -1.09 -.76 -1.45 -.76" +
          "C-1.84 -.77 -1.97 -.29 -1.71 0" +
          "C-1.97 .29 -1.84 .77 -1.45 .76C-1.09 .76 -1.13 .29 -.92 .29" +
          "H.92C1.13 .29 1.09 .76 1.45 .76" +
          "C1.84 .77 1.97 .29 1.71 0" +
          "C1.97 -.29 1.84 -.77 1.45 -.76C1.09 -.76 1.13 -.29 .92 -.29Z";
        shape(outline, "#fff1d2", "#fffaf3", 0.32);
        shape(outline, "#fff1d2", "#705140", 0.14);
        line("M-.81 .13H.81", "#dbb98d", 0.1);
        break;
      }
      case "seed":
        shape(
          "M-.86 -.7C-1.15 1.27 .67 1.49 .9 .72C1.06 -.16 .27 -.91 -.86 -.7Z",
          "#403344",
        );
        line(
          "M-.66 -.52Q-.06 -.33 .53 .82M-.72 -.38Q-.65 .31 .19 .86",
          "#f8dda5",
          0.15,
        );
        break;
      case "carrot":
        shape(
          "M.26 -.4Q.7 -1.38 1.06 -.89L.76 -.45Q1.57 -.85 1.43 -.23L.81 -.09Q1.47 .11 1 .41L.39 .17Z",
          "#61ab4c",
        );
        shape(
          "M-1.35 .51Q-1.46 .69 -1.18 .65L.49 .34Q1.05 .17 .64 -.58Q.31 -1.09 -.2 -.64Z",
          "#ff8527",
        );
        line(
          "M-.35 -.38L-.18 -.12M.04 .29L-.08 .07M-.76 .05L-.66 .23",
          "#b44818",
        );
        break;
      default: {
        const ball = item === "ball";
        if (!ball) {
          const tail = "M.48 .75Q.9 1.38 1.23 .87T1.86 .78";
          line(tail, "white", 0.25);
          line(tail, "#be375d", 0.13);
        }
        ctx.beginPath();
        ctx.arc(0, 0, 1, 0, Math.PI * 2);
        ctx.fillStyle = ball ? "#acd846" : "#ec6676";
        ctx.fill();
        ctx.lineWidth = 0.13;
        ctx.strokeStyle = "#fff";
        ctx.stroke();
        ctx.clip();
        if (ball) line("M-.9 -1Q.18 0 -.9 1M.9 -1Q-.18 0 .9 1", "white", 0.16);
        else {
          for (const offset of [-0.6, -0.2, 0.2, 0.6]) {
            ctx.beginPath();
            ctx.moveTo(-1, offset + 0.45);
            ctx.quadraticCurveTo(0, offset + 0.1, 1, offset - 0.75);
            ctx.strokeStyle = "#a62c50";
            ctx.lineWidth = 0.1;
            ctx.stroke();
          }
          line(
            "M-.93 -.55Q.31 -.29 .64 .94M-.7 -.81Q.55 -.47 .9 .55",
            "#ff9ba4",
            0.1,
          );
        }
      }
    }
    ctx.restore();
  };
})();
