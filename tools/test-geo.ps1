$names = @("Казани", "Казан", "Казань", "Москве", "Москв", "Москва", "Питер", "СПб", "Санкт-Петербург", "Сочи", "Новосибирске", "Екатеринбург")
$out = @()
foreach ($n in $names) {
  $u = "https://geocoding-api.open-meteo.com/v1/search?name=" + [uri]::EscapeDataString($n) + "&count=2&language=ru&format=json"
  try {
    $r = Invoke-RestMethod $u -TimeoutSec 20
    $list = @($r.results | ForEach-Object { "$($_.name)|$($_.country_code)|$([math]::Round($_.latitude,3))|$([math]::Round($_.longitude,3))" })
    $out += "$n => " + ($(if ($list.Count) { $list -join " ; " } else { "ПУСТО" }))
  } catch {
    $out += "$n => FAIL $($_.Exception.Message)"
  }
}
[System.IO.File]::WriteAllLines("C:\BaitDev\dl\geo-test.txt", $out, (New-Object System.Text.UTF8Encoding($false)))
"done"
