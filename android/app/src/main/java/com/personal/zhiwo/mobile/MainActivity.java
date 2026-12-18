package com.personal.zhiwo.mobile;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle state) {
        registerPlugin(ZhiwoVoicePlugin.class);
        registerPlugin(LocalFilePlugin.class);
        super.onCreate(state);
    }
}
