import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { AssetSnapshot } from '../models/snapshot.model';

export type { AssetSnapshot } from '../models/snapshot.model';

@Injectable({
  providedIn: 'root',
})
export class SnapshotService {
  private http = inject(HttpClient);
  private readonly API_URL = '/api/snapshots';

  getSnapshots(startDate?: string, endDate?: string): Observable<AssetSnapshot[]> {
    let params = new HttpParams();
    if (startDate) params = params.set('start_date', startDate);
    if (endDate) params = params.set('end_date', endDate);

    return this.http.get<AssetSnapshot[]>(this.API_URL, { params });
  }
}
