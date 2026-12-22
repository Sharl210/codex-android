package com.ce.ide.ssh;

import android.content.*;
import android.database.Cursor;
import android.database.sqlite.*;
import org.json.*;
import java.util.*;

/** An accepted request is durable before its ID is returned. Payloads stay out of history. */
final class TransferQueue extends SQLiteOpenHelper {
    TransferQueue(Context c){super(c,"file-transfers.db",null,1);}
    public void onCreate(SQLiteDatabase db){
        db.execSQL("CREATE TABLE requests(seq INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT UNIQUE NOT NULL,"+
            "scope TEXT NOT NULL,payload TEXT,state TEXT NOT NULL,message TEXT NOT NULL DEFAULT '',bytes INTEGER NOT NULL DEFAULT 0)");
    }
    public void onUpgrade(SQLiteDatabase db,int oldVersion,int newVersion){throw new IllegalStateException();}
    List<JSONObject> remaining()throws JSONException{
        List<JSONObject> rows=new ArrayList<>();
        try(Cursor c=getReadableDatabase().rawQuery("SELECT payload,state FROM requests WHERE payload IS NOT NULL ORDER BY seq",null)){
            while(c.moveToNext()){
                JSONObject r=new JSONObject(c.getString(0));
                String state=c.getString(1);
                if(Arrays.asList("cancelling","interrupting","discarding","cleaning").contains(state))
                    r.put("cleanupOnly",state);
                if(state.equals("cleanup_failed"))r.put("retryCleanup",true);
                else r.remove("retryCleanup");
                rows.add(r);
            }
        }
        return rows;
    }
    void append(JSONObject r)throws JSONException{
        ContentValues values=new ContentValues();
        values.put("id",r.getString("id"));
        values.put("scope",r.optString("scope"));
        values.put("payload",r.toString());
        values.put("state","queued");
        getWritableDatabase().insertOrThrow("requests",null,values);
    }
    void update(JSONObject r,String state,String message,long bytes,boolean complete){
        ContentValues values=new ContentValues();
        if(complete)values.putNull("payload");else values.put("payload",r.toString());
        if(complete||!"running".equals(state))values.put("state",state);
        values.put("message",message);values.put("bytes",bytes);
        if(getWritableDatabase().update("requests",values,"id=? AND payload IS NOT NULL",new String[]{r.optString("id")})!=1)
            throw new IllegalStateException("Missing transfer");
    }
    void running(String id){
        getWritableDatabase().execSQL("UPDATE requests SET state='running' WHERE id=? AND state='queued'",new Object[]{id});
    }
    boolean stop(String id,boolean all){
        SQLiteDatabase db=getWritableDatabase();
        db.beginTransaction();
        try{
            ContentValues values=new ContentValues();
            values.put("state",all?"interrupting":"cancelling");
            if(db.update("requests",values,"id=? AND payload IS NOT NULL",new String[]{id})!=1)return false;
            if(all)db.update("requests",values,"payload IS NOT NULL",null);
            db.setTransactionSuccessful();
            return true;
        }finally{db.endTransaction();}
    }
    void discard(){
        getWritableDatabase().execSQL("UPDATE requests SET state='discarding' WHERE payload IS NOT NULL AND state IN ('running','queued')");
    }
    JSONObject status(String id,String scope)throws JSONException{
        try(Cursor c=getReadableDatabase().rawQuery("SELECT state,message,bytes FROM requests WHERE id=? AND scope=?",new String[]{id,scope})){
            if(!c.moveToFirst())throw new SecurityException();
            return new JSONObject().put("id",id).put("state",c.getString(0)).put("message",c.getString(1)).put("bytes",c.getLong(2));
        }
    }
}
