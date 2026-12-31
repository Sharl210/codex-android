package com.ce.ide.ui;

public class ReadOnlyZoomTest {
    private static void near(float value,float target){
        if(Math.abs(value-target)>.001f)throw new AssertionError(value+" != "+target);
    }
    public static void main(String[] args){
        ReadOnlyZoom view=new ReadOnlyZoom();
        view.begin(120,350,60);
        view.move(160,360,120,400,800);
        near(view.scale,2);
        near(view.pageX(160),120);
        near(view.pageY(360),350);
        view.begin(200,350,0);
        view.move(250,200,0,400,800);
        near(view.pageX(210),120);
        near(view.pageY(210),350);
        view.move(-2000,-2000,0,400,800);
        near(view.pageX(400),400);
        near(view.pageY(800),800);
        view.begin(160,300,100);
        view.move(160,300,5,400,800);
        near(view.scale,1);
        near(view.x,0);
        near(view.y,0);
        view.begin(100,100,10);
        view.move(100,100,1000,400,800);
        near(view.scale,4);
        view.reset();
        near(view.pageX(240),240);
        near(view.pageY(540),540);
        System.out.println("PASS local zoom, pan, inverse picking and handoff reset");
    }
}
