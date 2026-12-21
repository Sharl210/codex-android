package com.ce.ide.ui;
public class DisplayRateTest {
    public static void main(String[] args){
        if(!DisplayRate.faster(1080,2400,240,1080,2400,120)
            ||DisplayRate.faster(720,1600,240,1080,2400,120)
            ||DisplayRate.faster(1080,2400,120,1080,2400,240)
            ||DisplayRate.faster(1080,2400,Float.NaN,1080,2400,120))throw new AssertionError();
        System.out.println("PASS native resolution and 240 Hz display preference");
    }
}
