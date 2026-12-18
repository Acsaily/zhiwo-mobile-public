package com.personal.zhiwo.mobile;

import android.Manifest;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.List;

@CapacitorPlugin(name = "ZhiwoVoice", permissions = {
    @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO })
})
public class ZhiwoVoicePlugin extends Plugin {
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable timeout = () -> finish(null, "识别超时");
    private SpeechRecognizer recognizer;
    private PluginCall active;

    @PluginMethod(returnType = PluginMethod.RETURN_CALLBACK)
    public void start(PluginCall call) {
        main.post(() -> {
            finish(null, "已取消");
            active = call;
            main.postDelayed(timeout, 30000);
            try {
                if (!SpeechRecognizer.isRecognitionAvailable(getContext())) {
                    finish(null, "未安装系统语音服务");
                } else if (Build.VERSION.SDK_INT < 31 || !SpeechRecognizer.isOnDeviceRecognitionAvailable(getContext())) {
                    finish(null, "设备没有离线语音服务");
                } else if (getPermissionState("microphone") != PermissionState.GRANTED) {
                    requestPermissionForAlias("microphone", call, "microphoneResult");
                } else {
                    microphoneResult(call);
                }
            } catch (RuntimeException error) {
                finish(null, "语音服务不可用");
            }
        });
    }

    @PermissionCallback
    private void microphoneResult(PluginCall call) {
        if (call == null || active != call) return;
        try {
            if (getPermissionState("microphone") != PermissionState.GRANTED) {
                finish(null, "未授权麦克风");
                return;
            }
            recognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(getContext());
            recognizer.setRecognitionListener(new Listener(call));
            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE, "zh-CN")
                .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
                .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
            recognizer.startListening(intent);
        } catch (RuntimeException error) {
            finish(null, "离线听写不可用");
        }
    }

    private final class Listener implements RecognitionListener {
        private final PluginCall session;

        Listener(PluginCall session) {
            this.session = session;
        }

        private String first(Bundle data) {
            List<String> results = data == null ? null : data.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
            return results == null || results.isEmpty() ? null : results.get(0);
        }

        public void onPartialResults(Bundle data) {
            if (active != session) return;
            String text = first(data);
            if (text == null || text.isEmpty()) return;
            session.setKeepAlive(true);
            session.resolve(new JSObject().put("text", text).put("partial", true));
        }

        public void onResults(Bundle data) {
            if (active != session) return;
            String text = first(data);
            finish(text, text == null || text.isEmpty() ? "没有听清" : null);
        }

        public void onError(int code) {
            if (active == session) finish(null, "中文语音识别失败");
        }

        public void onReadyForSpeech(Bundle params) {}
        public void onBeginningOfSpeech() {}
        public void onRmsChanged(float rms) {}
        public void onBufferReceived(byte[] buffer) {}
        public void onEndOfSpeech() {}
        public void onEvent(int type, Bundle params) {}
    }

    private void finish(String text, String reason) {
        main.removeCallbacks(timeout);
        PluginCall call = active;
        active = null;
        if (recognizer != null) {
            try {
                recognizer.destroy();
            } catch (RuntimeException ignored) {}
            recognizer = null;
        }
        if (call == null) return;
        call.setKeepAlive(false);
        call.resolve(new JSObject().put("text", text).put("reason", reason));
    }

    @PluginMethod
    public void stop(PluginCall call) {
        main.post(() -> {
            try {
                if (recognizer == null) finish(null, "请授权后重试");
                else {
                    main.removeCallbacks(timeout);
                    main.postDelayed(timeout, 4000);
                    recognizer.stopListening();
                }
            } catch (RuntimeException error) {
                finish(null, "语音服务中断");
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        main.post(() -> {
            finish(null, "已取消");
            call.resolve();
        });
    }

    @Override
    protected void handleOnStop() {
        finish(null, "已停止听写");
    }

    @Override
    protected void handleOnDestroy() {
        finish(null, "已停止听写");
    }
}
