package com.personal.zhiwo.mobile;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

@CapacitorPlugin(name = "LocalFile")
public class LocalFilePlugin extends Plugin {
    @PluginMethod
    public void save(PluginCall call) {
        Intent picker = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("application/json")
            .putExtra(Intent.EXTRA_LOCAL_ONLY, true)
            .putExtra(Intent.EXTRA_TITLE, "zhiwo-mobile.json");
        startActivityForResult(call, picker, "writeFile");
    }

    @ActivityCallback
    private void writeFile(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Uri uri = result.getData() == null ? null : result.getData().getData();
        String text = call.getString("text");
        if (result.getResultCode() != Activity.RESULT_OK || uri == null || text == null) {
            call.reject("未选择文件");
            return;
        }
        try (OutputStream stream = getContext().getContentResolver().openOutputStream(uri, "wt")) {
            if (stream == null) throw new IOException();
            stream.write(text.getBytes(StandardCharsets.UTF_8));
        } catch (IOException | RuntimeException error) {
            call.reject("写入失败");
            return;
        }
        call.resolve();
    }
}
