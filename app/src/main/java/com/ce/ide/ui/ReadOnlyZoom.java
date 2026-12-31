package com.ce.ide.ui;

/** Local transform in panel pixels. No web viewport or page scale changes. */
final class ReadOnlyZoom {
    float scale=1, x, y;
    private float focusX,focusY,span;

    void reset(){
        scale=1;
        x=y=span=0;
    }
    void begin(float cx,float cy,float distance){
        focusX=cx;
        focusY=cy;
        span=distance;
    }
    void move(float cx,float cy,float distance,int width,int height){
        float next=span>0&&distance>0?Math.max(1,Math.min(4,scale*distance/span)):scale;
        x=Math.max(width*(1-next),Math.min(0,cx-(focusX-x)*next/scale));
        y=Math.max(height*(1-next),Math.min(0,cy-(focusY-y)*next/scale));
        scale=next;
        begin(cx,cy,distance);
    }
    float pageX(float px){return (px-x)/scale;}
    float pageY(float py){return (py-y)/scale;}
}
